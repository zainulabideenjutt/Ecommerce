import { and, count, eq, inArray, or } from "drizzle-orm";
import { t } from "@/i18n";
import type { CartQuoteLine } from "@/shared/cart";
import type { AppliedCoupon, CouponType } from "@/shared/coupons";
import { formatPKR } from "@/shared/money";
import type { Conn } from "../db/client";
import { categories, couponCategories, couponProducts, couponRedemptions, coupons, products } from "../db/schema";

export interface CouponEvalResult {
  appliedCoupon: AppliedCoupon | null;
  discountPaisa: number;
  error: string | null;
}

export function formatCouponLabel(type: CouponType, value: number, applyPerItem = false): string {
  const base =
    type === "percent"
      ? `${Number((value / 100).toFixed(2))}% off`
      : `${formatPKR(value)} off`;
  return applyPerItem ? `${base} / item` : base;
}

/**
 * Computes total coupon discount in paisa across eligible cart lines.
 * When `applyPerItem` is true, each eligible unit receives up to the coupon discount (capped at `unitPrice`);
 * otherwise the coupon applies once against the combined `eligibleSubtotal`.
 */
export function computeCouponDiscount(
  coupon: { type: CouponType; value: number; maxDiscountPaisa: number | null; applyPerItem: boolean },
  eligibleLines: ReadonlyArray<{ unitPrice: number; quantity: number; lineTotal: number }>,
): number {
  const activeLines = eligibleLines.filter((l) => l.quantity > 0);
  if (activeLines.length === 0) return 0;

  if (coupon.applyPerItem) {
    if (coupon.type === "fixed") {
      return activeLines.reduce((sum, l) => sum + Math.min(coupon.value, l.unitPrice) * l.quantity, 0);
    }
    return activeLines.reduce((sum, l) => {
      let perUnit = Math.round((l.unitPrice * coupon.value) / 10_000);
      if (coupon.maxDiscountPaisa !== null) {
        perUnit = Math.min(perUnit, coupon.maxDiscountPaisa);
      }
      perUnit = Math.min(perUnit, l.unitPrice);
      return sum + perUnit * l.quantity;
    }, 0);
  }

  const eligibleSubtotal = activeLines.reduce((sum, l) => sum + l.lineTotal, 0);
  if (eligibleSubtotal <= 0) return 0;

  if (coupon.type === "fixed") {
    return Math.min(coupon.value, eligibleSubtotal);
  }
  let discountPaisa = Math.round((eligibleSubtotal * coupon.value) / 10_000);
  if (coupon.maxDiscountPaisa !== null) {
    discountPaisa = Math.min(discountPaisa, coupon.maxDiscountPaisa);
  }
  return Math.min(discountPaisa, eligibleSubtotal);
}

export function validateAndComputeCoupon(
  conn: Conn,
  input: {
    code: string;
    lines: CartQuoteLine[];
    subtotal: number;
    userId?: string | null;
    phone?: string | null;
    now?: number;
  },
): CouponEvalResult {
  const now = input.now ?? Date.now();
  const normalizedCode = input.code.trim().toUpperCase();
  if (!normalizedCode) {
    return { appliedCoupon: null, discountPaisa: 0, error: t("cart.coupon.error.invalid") };
  }

  const coupon = conn.select().from(coupons).where(eq(coupons.code, normalizedCode)).get();
  if (!coupon || !coupon.isActive) {
    return { appliedCoupon: null, discountPaisa: 0, error: t("cart.coupon.error.invalid") };
  }

  if (coupon.startsAt !== null && now < coupon.startsAt) {
    return { appliedCoupon: null, discountPaisa: 0, error: t("cart.coupon.error.notStarted") };
  }
  if (coupon.endsAt !== null && now > coupon.endsAt) {
    return { appliedCoupon: null, discountPaisa: 0, error: t("cart.coupon.error.expired") };
  }
  if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) {
    return { appliedCoupon: null, discountPaisa: 0, error: t("cart.coupon.error.limitReached") };
  }

  if (coupon.perCustomerLimit !== null && (input.userId || input.phone)) {
    const customerCond =
      input.userId && input.phone
        ? or(eq(couponRedemptions.userId, input.userId), eq(couponRedemptions.phone, input.phone))
        : input.userId
          ? eq(couponRedemptions.userId, input.userId)
          : eq(couponRedemptions.phone, input.phone!);
    const usedByCustomer =
      conn
        .select({ n: count() })
        .from(couponRedemptions)
        .where(and(eq(couponRedemptions.couponId, coupon.id), customerCond))
        .get()?.n ?? 0;
    if (usedByCustomer >= coupon.perCustomerLimit) {
      return { appliedCoupon: null, discountPaisa: 0, error: t("cart.coupon.error.perCustomerLimit") };
    }
  }

  // Minimum order check uses subtotal before coupon (consistent with D6).
  if (input.subtotal < coupon.minOrderPaisa) {
    return {
      appliedCoupon: null,
      discountPaisa: 0,
      error: t("cart.coupon.error.minSubtotal", { amount: formatPKR(coupon.minOrderPaisa) }),
    };
  }

  let eligibleLines = input.lines.filter((l) => l.quantity > 0);
  if (coupon.appliesTo === "products") {
    const allowedIds = new Set(
      conn
        .select({ productId: couponProducts.productId })
        .from(couponProducts)
        .where(eq(couponProducts.couponId, coupon.id))
        .all()
        .map((r) => r.productId),
    );
    eligibleLines = eligibleLines.filter((l) => allowedIds.has(l.productId));
  } else if (coupon.appliesTo === "categories") {
    const targetCatIds = conn
      .select({ categoryId: couponCategories.categoryId })
      .from(couponCategories)
      .where(eq(couponCategories.couponId, coupon.id))
      .all()
      .map((r) => r.categoryId);

    const allCats = conn.select({ id: categories.id, parentId: categories.parentId }).from(categories).all();
    const expandedCatIds = new Set<number>(targetCatIds);
    let added = true;
    while (added) {
      added = false;
      for (const c of allCats) {
        if (c.parentId !== null && expandedCatIds.has(c.parentId) && !expandedCatIds.has(c.id)) {
          expandedCatIds.add(c.id);
          added = true;
        }
      }
    }

    const lineProductIds = Array.from(new Set(eligibleLines.map((l) => l.productId)));
    const prodCategory = new Map<number, number>();
    if (lineProductIds.length > 0) {
      for (const p of conn.select({ id: products.id, categoryId: products.categoryId }).from(products).where(inArray(products.id, lineProductIds)).all()) {
        prodCategory.set(p.id, p.categoryId);
      }
    }

    eligibleLines = eligibleLines.filter((l) => expandedCatIds.has(prodCategory.get(l.productId) ?? -1));
  }

  const eligibleSubtotal = eligibleLines.reduce((sum, l) => sum + l.lineTotal, 0);

  if (eligibleSubtotal <= 0) {
    return {
      appliedCoupon: null,
      discountPaisa: 0,
      error: t("cart.coupon.error.notApplicable"),
    };
  }

  const discountPaisa = computeCouponDiscount(coupon, eligibleLines);

  return {
    appliedCoupon: {
      id: coupon.id,
      code: coupon.code,
      type: coupon.type,
      value: coupon.value,
      applyPerItem: coupon.applyPerItem,
      discountPaisa,
      label: formatCouponLabel(coupon.type, coupon.value, coupon.applyPerItem),
    },
    discountPaisa,
    error: null,
  };
}

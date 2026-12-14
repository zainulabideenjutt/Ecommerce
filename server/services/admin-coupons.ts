import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import type {
  AdminCouponDetail,
  AdminCouponListQuery,
  AdminCouponListResult,
  AdminCouponRow,
  CouponParsed,
  CouponStatus,
  CouponUpdateInput,
} from "@/shared/coupons";
import type { StaffUser } from "../auth/middleware";
import { likePattern, type Conn, type DB } from "../db/client";
import { categories, couponCategories, couponProducts, coupons, products } from "../db/schema";
import { AppError, conflict, notFound } from "../lib/errors";
import { logActivity } from "./activity-log";

export function computeCouponStatus(
  c: Pick<typeof coupons.$inferSelect, "isActive" | "startsAt" | "endsAt">,
  now = Date.now(),
): CouponStatus {
  if (!c.isActive) return "inactive";
  if (c.startsAt !== null && now < c.startsAt) return "scheduled";
  if (c.endsAt !== null && now > c.endsAt) return "expired";
  return "active";
}

function toRow(c: typeof coupons.$inferSelect, now: number): AdminCouponRow {
  return {
    id: c.id,
    code: c.code,
    type: c.type,
    value: c.value,
    minOrderPaisa: c.minOrderPaisa,
    maxDiscountPaisa: c.maxDiscountPaisa,
    usageLimit: c.usageLimit,
    perCustomerLimit: c.perCustomerLimit,
    usedCount: c.usedCount,
    appliesTo: c.appliesTo,
    applyPerItem: c.applyPerItem,
    startsAt: c.startsAt,
    endsAt: c.endsAt,
    isActive: c.isActive,
    status: computeCouponStatus(c, now),
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

export function listAdminCoupons(
  db: Conn,
  query: AdminCouponListQuery,
  now = Date.now(),
): AdminCouponListResult {
  const q = query.q?.trim().toUpperCase();
  const rows = db
    .select()
    .from(coupons)
    .where(q ? sql`${coupons.code} like ${likePattern(q)} escape '\\'` : undefined)
    .orderBy(desc(coupons.createdAt), desc(coupons.id))
    .all();

  const mapped = rows
    .map((r) => toRow(r, now))
    .filter((r) => (!query.status ? true : r.status === query.status));

  const total = mapped.length;
  const offset = (query.page - 1) * query.pageSize;
  return {
    coupons: mapped.slice(offset, offset + query.pageSize),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export function getAdminCoupon(db: Conn, id: number, now = Date.now()): AdminCouponDetail {
  const row = db.select().from(coupons).where(eq(coupons.id, id)).get();
  if (!row) throw notFound("Coupon not found.");
  const productIds = db
    .select({ productId: couponProducts.productId })
    .from(couponProducts)
    .where(eq(couponProducts.couponId, id))
    .all()
    .map((r) => r.productId);
  const categoryIds = db
    .select({ categoryId: couponCategories.categoryId })
    .from(couponCategories)
    .where(eq(couponCategories.couponId, id))
    .all()
    .map((r) => r.categoryId);

  return { ...toRow(row, now), productIds, categoryIds };
}

function validateTargetRefs(
  conn: Conn,
  appliesTo: "all" | "products" | "categories",
  productIds: number[],
  categoryIds: number[],
): void {
  if (appliesTo === "products") {
    const unique = Array.from(new Set(productIds));
    const found = unique.length
      ? conn
          .select({ id: products.id })
          .from(products)
          .where(and(inArray(products.id, unique), isNull(products.deletedAt)))
          .all()
      : [];
    if (found.length !== unique.length) {
      throw new AppError(422, "VALIDATION_ERROR", "One or more selected products do not exist.", {
        productIds: ["One or more selected products do not exist."],
      });
    }
  } else if (appliesTo === "categories") {
    const unique = Array.from(new Set(categoryIds));
    const found = unique.length
      ? conn.select({ id: categories.id }).from(categories).where(inArray(categories.id, unique)).all()
      : [];
    if (found.length !== unique.length) {
      throw new AppError(422, "VALIDATION_ERROR", "One or more selected categories do not exist.", {
        categoryIds: ["One or more selected categories do not exist."],
      });
    }
  }
}

export function createAdminCoupon(
  db: DB,
  actor: StaffUser,
  input: CouponParsed,
  meta: { ipAddress?: string | null; now?: number } = {},
): AdminCouponDetail {
  const now = meta.now ?? Date.now();
  return db.transaction((tx) => {
    const taken = tx.select({ id: coupons.id }).from(coupons).where(eq(coupons.code, input.code)).get();
    if (taken) {
      throw conflict("COUPON_CODE_TAKEN", "A coupon with this code already exists.", {
        code: ["A coupon with this code already exists."],
      });
    }

    const productIds = input.appliesTo === "products" ? Array.from(new Set(input.productIds)) : [];
    const categoryIds = input.appliesTo === "categories" ? Array.from(new Set(input.categoryIds)) : [];
    validateTargetRefs(tx, input.appliesTo, productIds, categoryIds);

    const created = tx
      .insert(coupons)
      .values({
        code: input.code,
        type: input.type,
        value: input.value,
        minOrderPaisa: input.minOrderPaisa,
        maxDiscountPaisa: input.type === "percent" ? (input.maxDiscountPaisa ?? null) : null,
        usageLimit: input.usageLimit ?? null,
        perCustomerLimit: input.perCustomerLimit ?? null,
        usedCount: 0,
        appliesTo: input.appliesTo,
        applyPerItem: input.applyPerItem,
        startsAt: input.startsAt ?? null,
        endsAt: input.endsAt ?? null,
        isActive: input.isActive,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();

    for (const pid of productIds) {
      tx.insert(couponProducts).values({ couponId: created.id, productId: pid }).run();
    }
    for (const cid of categoryIds) {
      tx.insert(couponCategories).values({ couponId: created.id, categoryId: cid }).run();
    }

    logActivity(
      tx,
      actor,
      {
        action: "coupon.create",
        entityType: "coupon",
        entityId: String(created.id),
        meta: { code: created.code, type: created.type, value: created.value },
        ipAddress: meta.ipAddress,
      },
      now,
    );

    return getAdminCoupon(tx, created.id, now);
  });
}

export function updateAdminCoupon(
  db: DB,
  actor: StaffUser,
  id: number,
  input: CouponUpdateInput,
  meta: { ipAddress?: string | null; now?: number } = {},
): AdminCouponDetail {
  const now = meta.now ?? Date.now();
  return db.transaction((tx) => {
    const existing = getAdminCoupon(tx, id, now);
    const nextCode = input.code ?? existing.code;
    const nextType = input.type ?? existing.type;
    const nextValue = input.value ?? existing.value;
    const nextAppliesTo = input.appliesTo ?? existing.appliesTo;
    const nextStartsAt = input.startsAt !== undefined ? input.startsAt : existing.startsAt;
    const nextEndsAt = input.endsAt !== undefined ? input.endsAt : existing.endsAt;
    const nextProductIds =
      nextAppliesTo === "products"
        ? Array.from(new Set(input.productIds ?? existing.productIds))
        : [];
    const nextCategoryIds =
      nextAppliesTo === "categories"
        ? Array.from(new Set(input.categoryIds ?? existing.categoryIds))
        : [];

    if (nextType === "percent" && nextValue > 10_000) {
      throw new AppError(422, "VALIDATION_ERROR", "Percentage discount cannot exceed 100%.", {
        value: ["Percentage discount cannot exceed 100%."],
      });
    }
    if (nextStartsAt != null && nextEndsAt != null && nextEndsAt < nextStartsAt) {
      throw new AppError(422, "VALIDATION_ERROR", "End time must be after start time.", {
        endsAt: ["End time must be after start time."],
      });
    }
    if (nextAppliesTo === "products" && nextProductIds.length === 0) {
      throw new AppError(422, "VALIDATION_ERROR", "Choose at least one product for this coupon.", {
        productIds: ["Choose at least one product for this coupon."],
      });
    }
    if (nextAppliesTo === "categories" && nextCategoryIds.length === 0) {
      throw new AppError(422, "VALIDATION_ERROR", "Choose at least one category for this coupon.", {
        categoryIds: ["Choose at least one category for this coupon."],
      });
    }

    if (nextCode !== existing.code) {
      const taken = tx
        .select({ id: coupons.id })
        .from(coupons)
        .where(and(eq(coupons.code, nextCode), ne(coupons.id, id)))
        .get();
      if (taken) {
        throw conflict("COUPON_CODE_TAKEN", "A coupon with this code already exists.", {
          code: ["A coupon with this code already exists."],
        });
      }
    }

    validateTargetRefs(tx, nextAppliesTo, nextProductIds, nextCategoryIds);

    tx.update(coupons)
      .set({
        code: nextCode,
        type: nextType,
        value: nextValue,
        minOrderPaisa: input.minOrderPaisa ?? existing.minOrderPaisa,
        maxDiscountPaisa:
          nextType === "percent"
            ? (input.maxDiscountPaisa !== undefined ? input.maxDiscountPaisa : existing.maxDiscountPaisa)
            : null,
        usageLimit: input.usageLimit !== undefined ? input.usageLimit : existing.usageLimit,
        perCustomerLimit:
          input.perCustomerLimit !== undefined ? input.perCustomerLimit : existing.perCustomerLimit,
        appliesTo: nextAppliesTo,
        applyPerItem: input.applyPerItem !== undefined ? input.applyPerItem : existing.applyPerItem,
        startsAt: nextStartsAt ?? null,
        endsAt: nextEndsAt ?? null,
        isActive: input.isActive !== undefined ? input.isActive : existing.isActive,
        updatedAt: now,
      })
      .where(eq(coupons.id, id))
      .run();

    tx.delete(couponProducts).where(eq(couponProducts.couponId, id)).run();
    for (const pid of nextProductIds) {
      tx.insert(couponProducts).values({ couponId: id, productId: pid }).run();
    }

    tx.delete(couponCategories).where(eq(couponCategories.couponId, id)).run();
    for (const cid of nextCategoryIds) {
      tx.insert(couponCategories).values({ couponId: id, categoryId: cid }).run();
    }

    logActivity(
      tx,
      actor,
      {
        action: "coupon.update",
        entityType: "coupon",
        entityId: String(id),
        meta: { code: nextCode, fields: Object.keys(input) },
        ipAddress: meta.ipAddress,
      },
      now,
    );

    return getAdminCoupon(tx, id, now);
  });
}

export function deleteAdminCoupon(
  db: DB,
  actor: StaffUser,
  id: number,
  meta: { ipAddress?: string | null; now?: number } = {},
): void {
  const now = meta.now ?? Date.now();
  db.transaction((tx) => {
    const existing = tx.select().from(coupons).where(eq(coupons.id, id)).get();
    if (!existing) throw notFound("Coupon not found.");
    if (existing.usedCount > 0) {
      throw conflict(
        "COUPON_IN_USE",
        "This coupon has already been redeemed on orders and cannot be deleted. Deactivate it instead.",
      );
    }
    tx.delete(coupons).where(eq(coupons.id, id)).run();
    logActivity(
      tx,
      actor,
      {
        action: "coupon.delete",
        entityType: "coupon",
        entityId: String(id),
        meta: { code: existing.code },
        ipAddress: meta.ipAddress,
      },
      now,
    );
  });
}

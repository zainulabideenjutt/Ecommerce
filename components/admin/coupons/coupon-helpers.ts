import { ApiError, parseRupees, rupeesText } from "@/client/admin-api";
import {
  couponInputSchema,
  type AdminCouponDetail,
  type AdminCouponRow,
  type CouponAppliesTo,
  type CouponStatus,
  type CouponType,
} from "@/shared/coupons";
import { formatDate } from "@/shared/format";
import { formatPKR } from "@/shared/money";

const PKT_OFFSET = "+05:00";
const PKT_MS = 5 * 3600_000;

export const COUPON_COPY = {
  filterStatusLabel: "Filter coupons by status",
  statusAll: "All",
  pagesLabel: "Coupon pages",
  actionsCol: "Actions",
  editAction: "Edit",
  appliesToCol: "Applies to",
  appliesToLabel: "Applies to",
  appliesToAll: "All products",
  appliesToProducts: "Specific products",
  appliesToCategories: "Specific categories",
  pickProductsLabel: "Eligible products",
  pickCategoriesLabel: "Eligible categories",
  searchProductsPlaceholder: "Search products by name or SKU…",
  searchCategoriesPlaceholder: "Search categories…",
  chooseProductsPlaceholder: "Select products…",
  chooseCategoriesPlaceholder: "Select categories…",
  noProductsMatch: "No matching products.",
  noCategoriesMatch: "No matching categories.",
  removeTargetAria: "Remove {name}",
  generalCard: "Discount details",
  generalHint: "Define the coupon code, discount value, and status.",
  limitsCard: "Order & usage limits",
  limitsHint: "Optional minimum spend and redemption caps.",
  scheduleCard: "Schedule & eligibility",
  scheduleHint: "Optional Pakistan Time (PKT) validity dates and catalog scope.",
  unlimited: "Unlimited",
  perCustomerSuffix: "{count} / customer",
  capPrefix: "Cap:",
  applyPerItemBadge: "Per item",
  applyOverallOrderBadge: "Whole order",
  noExpiry: "No expiry",
  fromDate: "From {date}",
  untilDate: "Until {date}",
  deleting: "Deleting…",
  invalidPercent: "Enter a percentage between 0.01 and 100.",
  invalidRupees: "Enter a valid PKR amount (e.g. 500).",
  invalidPositiveInt: "Enter a whole number greater than 0.",
  minSubtotalHint: "Leave 0 or blank for no minimum order subtotal.",
  maxDiscountHint: "Optional maximum PKR discount for percentage coupons.",
  startsAtHint: "Starts at 00:00 PKT on the selected date.",
  endsAtHint: "Ends at 23:59 PKT on the selected date.",
  isActiveHint: "Turn off to pause this coupon without deleting it.",
  redeemedNote: "Redeemed {count} time(s). Redeemed coupons cannot be deleted; deactivate instead.",
  invalidDateRange: "End time must be after start time.",
  chooseProductRequired: "Choose at least one product for this coupon.",
  chooseCategoryRequired: "Choose at least one category for this coupon.",
  validationSummary: "Please check the highlighted fields.",
} as const;

export function basisPointsToPercentInput(bp: number | null | undefined): string {
  if (bp == null || !Number.isFinite(bp) || bp <= 0) return "";
  return Number((bp / 100).toFixed(2)).toString();
}

/**
 * Converts a UI percentage string (e.g. "15" or "12.5") to integer basis points (1500, 1250).
 * Empty string -> null; valid (0, 100] -> integer 1..10000; invalid -> NaN.
 */
export function percentInputToBasisPoints(text: string): number | null {
  const clean = text.trim().replace(/%$/, "").trim();
  if (clean === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return Number.NaN;
  const bp = Math.round(Number(clean) * 100);
  if (!Number.isSafeInteger(bp) || bp < 1 || bp > 10_000) return Number.NaN;
  return bp;
}

export function parseOptionalPositiveInt(text: string): number | null {
  const clean = text.trim();
  if (clean === "") return null;
  if (!/^\d+$/.test(clean)) return Number.NaN;
  const n = Number(clean);
  if (!Number.isSafeInteger(n) || n <= 0) return Number.NaN;
  return n;
}

export function formatCouponDiscount(coupon: Pick<AdminCouponRow, "type" | "value">): string {
  if (coupon.type === "percent") {
    const pct = basisPointsToPercentInput(coupon.value) || "0";
    return `${pct}% off`;
  }
  return `${formatPKR(coupon.value)} off`;
}

export function formatAppliesToLabel(appliesTo: CouponAppliesTo): string {
  switch (appliesTo) {
    case "products":
      return COUPON_COPY.appliesToProducts;
    case "categories":
      return COUPON_COPY.appliesToCategories;
    default:
      return COUPON_COPY.appliesToAll;
  }
}

export function pktDateStart(dateStr: string): number | null {
  const clean = dateStr.trim();
  if (!clean) return null;
  const ms = Date.parse(`${clean}T00:00:00${PKT_OFFSET}`);
  return Number.isFinite(ms) ? ms : null;
}

export function pktDateEnd(dateStr: string): number | null {
  const clean = dateStr.trim();
  if (!clean) return null;
  const ms = Date.parse(`${clean}T23:59:59${PKT_OFFSET}`);
  return Number.isFinite(ms) ? ms : null;
}

export function toPktDateInput(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return "";
  return new Date(ms + PKT_MS).toISOString().slice(0, 10);
}

export function formatCouponValidity(startsAt: number | null, endsAt: number | null): string {
  if (startsAt != null && endsAt != null) {
    return `${formatDate(startsAt)} – ${formatDate(endsAt)}`;
  }
  if (startsAt != null) {
    return COUPON_COPY.fromDate.replace("{date}", formatDate(startsAt));
  }
  if (endsAt != null) {
    return COUPON_COPY.untilDate.replace("{date}", formatDate(endsAt));
  }
  return COUPON_COPY.noExpiry;
}

/** The coupons list opens in two places: its own page and a Settings tab. Forms return to where they came from. */
export function couponListPath(from?: string): "/admin/coupons" | "/admin/settings/coupons" {
  return from === "settings" ? "/admin/settings/coupons" : "/admin/coupons";
}

export function buildCouponsListHref(
  params: {
    q?: string;
    status?: CouponStatus;
    page?: number;
  },
  base = couponListPath(),
): string {
  const sp = new URLSearchParams();
  if (params.q && params.q.trim().length > 0) sp.set("q", params.q.trim());
  if (params.status) sp.set("status", params.status);
  if (params.page && params.page > 1) sp.set("page", String(params.page));
  const qs = sp.toString();
  return `${base}${qs ? `?${qs}` : ""}`;
}

export interface CouponFormValues {
  code: string;
  type: CouponType;
  valueText: string;
  maxDiscountText: string;
  minSubtotalText: string;
  usageLimitText: string;
  perCustomerLimitText: string;
  startsAtDate: string;
  endsAtDate: string;
  appliesTo: CouponAppliesTo;
  applyPerItem: boolean;
  productIds: number[];
  categoryIds: number[];
  isActive: boolean;
}

export function initialCouponFormValues(coupon?: AdminCouponDetail): CouponFormValues {
  if (!coupon) {
    return {
      code: "",
      type: "percent",
      valueText: "",
      maxDiscountText: "",
      minSubtotalText: "0",
      usageLimitText: "",
      perCustomerLimitText: "",
      startsAtDate: "",
      endsAtDate: "",
      appliesTo: "all",
      applyPerItem: true,
      productIds: [],
      categoryIds: [],
      isActive: true,
    };
  }
  return {
    code: coupon.code,
    type: coupon.type,
    valueText: coupon.type === "percent" ? basisPointsToPercentInput(coupon.value) : rupeesText(coupon.value),
    maxDiscountText: coupon.type === "percent" ? rupeesText(coupon.maxDiscountPaisa) : "",
    minSubtotalText: rupeesText(coupon.minOrderPaisa),
    usageLimitText: coupon.usageLimit != null ? String(coupon.usageLimit) : "",
    perCustomerLimitText: coupon.perCustomerLimit != null ? String(coupon.perCustomerLimit) : "",
    startsAtDate: toPktDateInput(coupon.startsAt),
    endsAtDate: toPktDateInput(coupon.endsAt),
    appliesTo: coupon.appliesTo,
    applyPerItem: coupon.applyPerItem,
    productIds: coupon.productIds,
    categoryIds: coupon.categoryIds,
    isActive: coupon.isActive,
  };
}

export function toCouponPayload(v: CouponFormValues) {
  const valuePaisaOrBp =
    v.type === "percent" ? percentInputToBasisPoints(v.valueText) : parseRupees(v.valueText);
  const minOrderPaisa = parseRupees(v.minSubtotalText) ?? 0;
  const maxDiscountPaisa = v.type === "percent" ? parseRupees(v.maxDiscountText) : null;
  const usageLimit = parseOptionalPositiveInt(v.usageLimitText);
  const perCustomerLimit = parseOptionalPositiveInt(v.perCustomerLimitText);

  return {
    code: v.code.trim().toUpperCase(),
    type: v.type,
    value: valuePaisaOrBp,
    minOrderPaisa,
    maxDiscountPaisa,
    usageLimit,
    perCustomerLimit,
    appliesTo: v.appliesTo,
    applyPerItem: v.applyPerItem,
    productIds: v.appliesTo === "products" ? v.productIds : [],
    categoryIds: v.appliesTo === "categories" ? v.categoryIds : [],
    startsAt: pktDateStart(v.startsAtDate),
    endsAt: pktDateEnd(v.endsAtDate),
    isActive: v.isActive,
  };
}

export const COUPON_API_TO_UI_FIELD: Record<string, keyof CouponFormValues> = {
  code: "code",
  type: "type",
  value: "valueText",
  valueText: "valueText",
  maxDiscountPaisa: "maxDiscountText",
  maxDiscountText: "maxDiscountText",
  minOrderPaisa: "minSubtotalText",
  minSubtotalText: "minSubtotalText",
  usageLimit: "usageLimitText",
  usageLimitText: "usageLimitText",
  perCustomerLimit: "perCustomerLimitText",
  perCustomerLimitText: "perCustomerLimitText",
  startsAt: "startsAtDate",
  startsAtDate: "startsAtDate",
  endsAt: "endsAtDate",
  endsAtDate: "endsAtDate",
  appliesTo: "appliesTo",
  applyPerItem: "applyPerItem",
  productIds: "productIds",
  categoryIds: "categoryIds",
  isActive: "isActive",
};

const COUPON_INLINE_FIELDS = new Set<keyof CouponFormValues>([
  "code",
  "valueText",
  "maxDiscountText",
  "minSubtotalText",
  "usageLimitText",
  "perCustomerLimitText",
  "startsAtDate",
  "endsAtDate",
  "productIds",
  "categoryIds",
]);

export function validateCouponForm({ value }: { value: CouponFormValues }) {
  const fields: Partial<Record<keyof CouponFormValues, string>> = {};
  const payload = toCouponPayload(value);

  if (payload.value === null || Number.isNaN(payload.value)) {
    fields.valueText = value.type === "percent" ? COUPON_COPY.invalidPercent : COUPON_COPY.invalidRupees;
  }
  if (Number.isNaN(payload.minOrderPaisa)) {
    fields.minSubtotalText = COUPON_COPY.invalidRupees;
  }
  if (value.type === "percent" && value.maxDiscountText.trim() !== "") {
    const cap = payload.maxDiscountPaisa;
    if (cap === null || Number.isNaN(cap) || cap <= 0) {
      fields.maxDiscountText = COUPON_COPY.invalidRupees;
    }
  }
  if (Number.isNaN(payload.usageLimit)) {
    fields.usageLimitText = COUPON_COPY.invalidPositiveInt;
  }
  if (Number.isNaN(payload.perCustomerLimit)) {
    fields.perCustomerLimitText = COUPON_COPY.invalidPositiveInt;
  }

  const rootErrors: string[] = [];
  const parsed = couponInputSchema.safeParse(payload);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const rawKey = issue.path.map(String).join(".");
      const topKey = issue.path[0] != null ? String(issue.path[0]) : "";
      const mapped = COUPON_API_TO_UI_FIELD[rawKey] ?? COUPON_API_TO_UI_FIELD[topKey];
      if (mapped) {
        fields[mapped] ??= issue.message;
      } else {
        rootErrors.push(issue.message);
      }
    }
  }

  // Cross-field refinements (also run even if base Zod object checks skipped superRefine).
  if (payload.startsAt != null && payload.endsAt != null && payload.endsAt < payload.startsAt) {
    fields.endsAtDate ??= COUPON_COPY.invalidDateRange;
  }
  if (payload.appliesTo === "products" && payload.productIds.length === 0) {
    fields.productIds ??= COUPON_COPY.chooseProductRequired;
  }
  if (payload.appliesTo === "categories" && payload.categoryIds.length === 0) {
    fields.categoryIds ??= COUPON_COPY.chooseCategoryRequired;
  }

  if (Object.keys(fields).length > 0 || rootErrors.length > 0) {
    return {
      form: rootErrors[0] ?? COUPON_COPY.validationSummary,
      fields,
    };
  }
  return undefined;
}

export function mapCouponApiError(error: unknown): unknown {
  if (!(error instanceof ApiError)) return error;
  const mappedFields: Record<string, string[]> = {};
  const extraMessages: string[] = [];

  for (const [key, msgs] of Object.entries(error.fields)) {
    if (!msgs || msgs.length === 0) continue;
    const topKey = key.split(".")[0] ?? "";
    const uiKey = COUPON_API_TO_UI_FIELD[key] ?? COUPON_API_TO_UI_FIELD[topKey];
    if (uiKey && COUPON_INLINE_FIELDS.has(uiKey)) {
      (mappedFields[uiKey] ??= []).push(...msgs);
    } else {
      extraMessages.push(...msgs);
    }
  }

  if (Object.keys(mappedFields).length > 0) {
    return new ApiError(error.status, error.code, error.message, mappedFields);
  }
  if (extraMessages.length > 0) {
    return new ApiError(error.status, error.code, extraMessages[0] ?? error.message, {});
  }
  return error;
}

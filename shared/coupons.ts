import { z } from "zod";

export const COUPON_TYPES = ["percent", "fixed"] as const;
export type CouponType = (typeof COUPON_TYPES)[number];

export const COUPON_APPLIES_TO = ["all", "products", "categories"] as const;
export type CouponAppliesTo = (typeof COUPON_APPLIES_TO)[number];

export const COUPON_STATUSES = ["active", "scheduled", "expired", "inactive"] as const;
export type CouponStatus = (typeof COUPON_STATUSES)[number];

export interface AppliedCoupon {
  id: number;
  code: string;
  type: CouponType;
  value: number;
  applyPerItem: boolean;
  discountPaisa: number;
  label: string;
}

export const couponCodeSchema = z
  .string()
  .trim()
  .min(2, "Enter a coupon code.")
  .max(40, "Keep the coupon code under 40 characters.")
  .regex(/^[A-Za-z0-9_-]+$/, "Use only letters, numbers, dashes, or underscores.")
  .transform((v) => v.toUpperCase());

const couponFields = {
  code: couponCodeSchema,
  type: z.enum(COUPON_TYPES),
  value: z.number().int().positive("Discount value must be greater than zero."),
  minOrderPaisa: z.number().int().min(0).default(0),
  maxDiscountPaisa: z.number().int().positive().nullable().optional(),
  usageLimit: z.number().int().positive().nullable().optional(),
  perCustomerLimit: z.number().int().positive().nullable().optional(),
  appliesTo: z.enum(COUPON_APPLIES_TO).default("all"),
  applyPerItem: z.boolean().optional().default(false),
  productIds: z.array(z.number().int().positive()).max(500).optional().default([]),
  categoryIds: z.array(z.number().int().positive()).max(500).optional().default([]),
  startsAt: z.number().int().nonnegative().nullable().optional(),
  endsAt: z.number().int().nonnegative().nullable().optional(),
  isActive: z.boolean().optional().default(true),
};

function refineCoupon(
  data: {
    type?: CouponType;
    value?: number;
    appliesTo?: CouponAppliesTo;
    productIds?: number[];
    categoryIds?: number[];
    startsAt?: number | null;
    endsAt?: number | null;
  },
  ctx: z.RefinementCtx,
) {
  if (data.type === "percent" && data.value !== undefined && data.value > 10_000) {
    ctx.addIssue({
      code: "custom",
      path: ["value"],
      message: "Percentage discount cannot exceed 100% (10000 basis points).",
    });
  }
  if (data.startsAt != null && data.endsAt != null && data.endsAt < data.startsAt) {
    ctx.addIssue({
      code: "custom",
      path: ["endsAt"],
      message: "End time must be after start time.",
    });
  }
  if (data.appliesTo === "products" && (!data.productIds || data.productIds.length === 0)) {
    ctx.addIssue({
      code: "custom",
      path: ["productIds"],
      message: "Choose at least one product for this coupon.",
    });
  }
  if (data.appliesTo === "categories" && (!data.categoryIds || data.categoryIds.length === 0)) {
    ctx.addIssue({
      code: "custom",
      path: ["categoryIds"],
      message: "Choose at least one category for this coupon.",
    });
  }
}

export const couponInputSchema = z.object(couponFields).superRefine(refineCoupon);
export type CouponInput = z.input<typeof couponInputSchema>;
export type CouponParsed = z.output<typeof couponInputSchema>;

export const couponUpdateSchema = z
  .object({
    code: couponFields.code.optional(),
    type: couponFields.type.optional(),
    value: couponFields.value.optional(),
    minOrderPaisa: z.number().int().min(0).optional(),
    maxDiscountPaisa: couponFields.maxDiscountPaisa,
    usageLimit: couponFields.usageLimit,
    perCustomerLimit: couponFields.perCustomerLimit,
    appliesTo: z.enum(COUPON_APPLIES_TO).optional(),
    applyPerItem: z.boolean().optional(),
    productIds: z.array(z.number().int().positive()).max(500).optional(),
    categoryIds: z.array(z.number().int().positive()).max(500).optional(),
    startsAt: couponFields.startsAt,
    endsAt: couponFields.endsAt,
    isActive: z.boolean().optional(),
  })
  .superRefine(refineCoupon);
export type CouponUpdateInput = z.input<typeof couponUpdateSchema>;

export const adminCouponListQuerySchema = z.object({
  q: z.string().trim().max(64).optional(),
  status: z.enum(COUPON_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type AdminCouponListQuery = z.output<typeof adminCouponListQuerySchema>;

export interface AdminCouponRow {
  id: number;
  code: string;
  type: CouponType;
  value: number;
  minOrderPaisa: number;
  maxDiscountPaisa: number | null;
  usageLimit: number | null;
  perCustomerLimit: number | null;
  usedCount: number;
  appliesTo: CouponAppliesTo;
  applyPerItem: boolean;
  startsAt: number | null;
  endsAt: number | null;
  isActive: boolean;
  status: CouponStatus;
  createdAt: number;
  updatedAt: number;
}

export interface AdminCouponDetail extends AdminCouponRow {
  productIds: number[];
  categoryIds: number[];
}

export interface AdminCouponListResult {
  coupons: AdminCouponRow[];
  total: number;
  page: number;
  pageSize: number;
}

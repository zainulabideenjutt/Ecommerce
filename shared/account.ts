import { z } from "zod";
import type { OrderStatus, OrderSummary, PaymentStatus } from "./orders";
import { pkMobileSchema } from "./phone";
import { PAYMENT_METHODS } from "./settings";

export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2, "Enter your full name.").max(80).optional(),
    phoneNumber: z.union([pkMobileSchema, z.literal(""), z.null()]).optional(),
  })
  .refine((v) => v.name !== undefined || v.phoneNumber !== undefined, {
    message: "Provide at least one field to update.",
  });
export type UpdateProfileInput = z.input<typeof updateProfileSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password.").max(128),
  newPassword: z
    .string()
    .min(10, "Password must be at least 10 characters.")
    .max(128, "Password must be at most 128 characters."),
});
export type ChangePasswordInput = z.input<typeof changePasswordSchema>;

export const addressInputSchema = z.object({
  label: z
    .string()
    .trim()
    .max(40, "Keep the label under 40 characters.")
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  fullName: z.string().trim().min(2, "Enter recipient name.").max(80),
  phone: pkMobileSchema,
  cityId: z.number().int().positive("Choose a city."),
  addressLine: z.string().trim().min(10, "Enter your full address (house, street, area).").max(300),
  isDefault: z.boolean().optional().default(false),
});
export type AddressInput = z.input<typeof addressInputSchema>;

export const addressUpdateSchema = addressInputSchema
  .partial()
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: "Provide at least one field to update.",
  });
export type AddressUpdateInput = z.input<typeof addressUpdateSchema>;

export interface AddressDTO {
  id: number;
  label: string | null;
  fullName: string;
  phone: string;
  cityId: number;
  cityName: string;
  province: string;
  codEnabled: boolean;
  addressLine: string;
  isDefault: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface CustomerProfileDTO {
  id: string;
  name: string;
  email: string;
  phoneNumber: string | null;
  phoneNumberVerified: boolean;
  createdAt: number;
  stats: {
    totalOrders: number;
    inProgressOrders: number;
    savedAddresses: number;
    wishlistItems: number;
  };
}

/** Status filters on My orders (FR-8.1): several order statuses read as one tab. */
export const CUSTOMER_ORDER_GROUPS = ["pending", "in_progress", "shipped", "delivered", "cancelled", "returned"] as const;
export type CustomerOrderGroup = (typeof CUSTOMER_ORDER_GROUPS)[number];
export const CUSTOMER_ORDER_GROUP_STATUSES: Record<CustomerOrderGroup, readonly OrderStatus[]> = {
  pending: ["pending_confirmation"],
  in_progress: ["confirmed", "packed"],
  shipped: ["shipped"],
  delivered: ["delivered"],
  cancelled: ["cancelled"],
  returned: ["returned", "refunded"],
};
export const CUSTOMER_ORDER_PERIODS = ["30d", "6m", "year"] as const;
export type CustomerOrderPeriod = (typeof CUSTOMER_ORDER_PERIODS)[number];
export const CUSTOMER_ORDER_SORTS = ["newest", "oldest"] as const;
export type CustomerOrderSort = (typeof CUSTOMER_ORDER_SORTS)[number];

export const customerOrdersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
  /** Order number or product name. */
  q: z.string().trim().max(100).optional(),
  status: z.enum(CUSTOMER_ORDER_GROUPS).optional(),
  period: z.enum(CUSTOMER_ORDER_PERIODS).optional(),
  payment: z.enum(PAYMENT_METHODS).optional(),
  sort: z.enum(CUSTOMER_ORDER_SORTS).default("newest"),
});
export type CustomerOrdersQuery = z.output<typeof customerOrdersQuerySchema>;

export interface CustomerOrderSummary extends OrderSummary {
  paymentStatus: PaymentStatus;
  canCancel: boolean;
}

export interface CustomerOrdersResult {
  orders: CustomerOrderSummary[];
  /** Orders matching every filter. */
  total: number;
  page: number;
  pageSize: number;
  /** All the customer's orders, ignoring filters. */
  allCount: number;
  /** Per status tab, with the search, period and payment filters applied. */
  counts: Record<CustomerOrderGroup | "all", number>;
}

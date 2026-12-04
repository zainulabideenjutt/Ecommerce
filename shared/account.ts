import { z } from "zod";
import type { OrderSummary, PaymentStatus } from "./orders";
import { pkMobileSchema } from "./phone";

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

export const customerOrdersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
});
export type CustomerOrdersQuery = z.output<typeof customerOrdersQuerySchema>;

export interface CustomerOrderSummary extends OrderSummary {
  paymentStatus: PaymentStatus;
  canCancel: boolean;
}

export interface CustomerOrdersResult {
  orders: CustomerOrderSummary[];
  total: number;
  page: number;
  pageSize: number;
}

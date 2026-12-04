import { z } from "zod";
import type { AddressDTO } from "./account";
import type { OrderSummary, PaymentStatus } from "./orders";

export const ADMIN_CUSTOMER_SEGMENTS = ["all", "repeat", "cod_blocked", "banned"] as const;
export type AdminCustomerSegment = (typeof ADMIN_CUSTOMER_SEGMENTS)[number];

export const adminCustomerListQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  segment: z.enum(ADMIN_CUSTOMER_SEGMENTS).default("all"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type AdminCustomerListQuery = z.output<typeof adminCustomerListQuerySchema>;

export const adminCustomerUpdateSchema = z
  .object({
    banned: z.boolean().optional(),
    banReason: z.string().trim().max(300).nullable().optional(),
    codBlocked: z.boolean().optional(),
    codBlockReason: z.string().trim().max(300).nullable().optional(),
  })
  .refine((v) => v.banned !== undefined || v.codBlocked !== undefined, {
    message: "Provide at least one control to update.",
  });
export type AdminCustomerUpdateInput = z.input<typeof adminCustomerUpdateSchema>;

export interface AdminCustomerRow {
  id: string;
  name: string;
  email: string;
  phoneNumber: string | null;
  phoneNumberVerified: boolean;
  banned: boolean;
  codBlocked: boolean;
  orderCount: number;
  totalSpentPaisa: number;
  returnedCount: number;
  /** City of the default saved address, if any. */
  primaryCity: string | null;
  createdAt: number;
}

export interface AdminCustomerListResult {
  customers: AdminCustomerRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AdminCustomerOrderRow extends OrderSummary {
  paymentStatus: PaymentStatus;
}

export interface AdminCustomerDetail extends AdminCustomerRow {
  banReason: string | null;
  codBlockReason: string | null;
  deliveredOrders: number;
  returnedOrders: number;
  addresses: AddressDTO[];
  orders: AdminCustomerOrderRow[];
}

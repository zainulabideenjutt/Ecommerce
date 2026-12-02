"use client";

import { adminFetch } from "@/client/admin-api";
import type {
  AddBlacklistInput,
  AdminCancelOrderInput,
  AdminOrderActionResult,
  AdminOrderListResult,
  AdminVariantSearchResult,
  BlacklistEntry,
  ChangeOrderStatusInput,
  ConfirmOrderInput,
  EditOrderInput,
} from "@/shared/admin-orders";

// Phase 8 admin order endpoints (shared/admin-orders.ts). Errors surface as ApiError from adminFetch.

export const adminOrdersApi = {
  pendingCount: async () => (await adminFetch<AdminOrderListResult>("/orders?queue=pending&pageSize=1")).pendingCount,
  confirm: (id: number, input: ConfirmOrderInput) => adminFetch<AdminOrderActionResult>(`/orders/${id}/confirm`, { json: input }),
  changeStatus: (id: number, input: ChangeOrderStatusInput) => adminFetch<AdminOrderActionResult>(`/orders/${id}/status`, { json: input }),
  cancel: (id: number, input: AdminCancelOrderInput) => adminFetch<AdminOrderActionResult>(`/orders/${id}/cancel`, { json: input }),
  edit: (id: number, input: EditOrderInput) => adminFetch<AdminOrderActionResult>(`/orders/${id}`, { method: "PATCH", json: input }),
  searchVariants: (q: string) => adminFetch<AdminVariantSearchResult>(`/variants/search?q=${encodeURIComponent(q)}`),
  addToBlacklist: (input: AddBlacklistInput) => adminFetch<BlacklistEntry>("/blacklist", { json: input }),
  removeFromBlacklist: (phone: string) => adminFetch<void>(`/blacklist/${encodeURIComponent(phone)}`, { method: "DELETE" }),
};

/** API error → one friendly line (first field message, else the error message). */
export function errorText(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "fields" in error && "message" in error) {
    const fields = (error as { fields: Record<string, string[] | string> }).fields;
    const first = Object.values(fields ?? {})[0];
    const msg = Array.isArray(first) ? first[0] : first;
    return msg || String((error as { message: string }).message) || fallback;
  }
  return error instanceof Error && error.message ? error.message : fallback;
}

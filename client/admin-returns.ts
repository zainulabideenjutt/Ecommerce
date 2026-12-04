"use client";

import { adminFetch } from "@/client/admin-api";
import type { AdminOrderActionResult } from "@/shared/admin-orders";
import type {
  AdminReturnDetail,
  ReceivedBackInput,
  RefundInput,
  ReplacementOrderInput,
  ReplacementOrderResult,
  ReturnDecisionInput,
} from "@/shared/returns";

// Phase 16 admin endpoints (shared/returns.ts). Errors surface as ApiError from adminFetch.
export const adminReturnsApi = {
  approve: (id: number, input: ReturnDecisionInput) => adminFetch<AdminReturnDetail>(`/returns/${id}/approve`, { json: input }),
  reject: (id: number, input: ReturnDecisionInput) => adminFetch<AdminReturnDetail>(`/returns/${id}/reject`, { json: input }),
  createReplacement: (id: number, input: ReplacementOrderInput) => adminFetch<ReplacementOrderResult>(`/returns/${id}/replacement-order`, { json: input }),
  receivedBack: (orderId: number, input: ReceivedBackInput) => adminFetch<AdminOrderActionResult>(`/orders/${orderId}/received-back`, { json: input }),
  refund: (orderId: number, input: RefundInput) => adminFetch<AdminOrderActionResult>(`/orders/${orderId}/refunds`, { json: input }),
};

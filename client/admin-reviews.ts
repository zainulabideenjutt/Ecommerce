"use client";

import { adminFetch } from "@/client/admin-api";
import type { AdminReviewListResult, AdminReviewRow, ReviewModerationInput } from "@/shared/reviews";

// Phase 17 admin endpoints (shared/reviews.ts). Errors surface as ApiError from adminFetch.
export const adminReviewsApi = {
  pendingCount: async () => (await adminFetch<AdminReviewListResult>("/reviews?tab=pending")).counts.pending,
  moderate: (id: number, input: ReviewModerationInput) => adminFetch<AdminReviewRow>(`/reviews/${id}`, { method: "PATCH", json: input }),
  remove: (id: number) => adminFetch<void>(`/reviews/${id}`, { method: "DELETE" }),
};

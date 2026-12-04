"use client";

import { adminFetch } from "@/client/admin-api";
import type { NotificationTemplateDTO, NotificationTemplateUpdateInput } from "@/shared/notifications";

// Phase 11 admin endpoints (server/routes/admin-notifications.ts). Errors surface as ApiError.
export const adminNotificationsApi = {
  update: (id: number, input: NotificationTemplateUpdateInput) =>
    adminFetch<{ template: NotificationTemplateDTO }>(`/notification-templates/${id}`, { method: "PATCH", json: input }),
};

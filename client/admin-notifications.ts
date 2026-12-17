"use client";

import { adminFetch } from "@/client/admin-api";
import type { NotificationTemplateDTO, NotificationTemplateUpdateInput } from "@/shared/notifications";
import type { AdminPushDTO } from "@/shared/push";
import type { AdminWhatsAppDTO, WhatsAppConnectionInput, WhatsAppTestDTO } from "@/shared/whatsapp";

// Phase 11 admin endpoints (server/routes/admin-notifications.ts). Errors surface as ApiError.
export const adminNotificationsApi = {
  update: (id: number, input: NotificationTemplateUpdateInput) =>
    adminFetch<{ template: NotificationTemplateDTO }>(`/notification-templates/${id}`, { method: "PATCH", json: input }),
};

// The WhatsApp Business connection (FR-10.1, D7). Every call answers with the whole page state.
export const adminWhatsAppApi = {
  connect: (input: WhatsAppConnectionInput) => adminFetch<AdminWhatsAppDTO>("/whatsapp/connection", { method: "PUT", json: input }),
  setEnabled: (enabled: boolean) => adminFetch<AdminWhatsAppDTO>("/whatsapp", { method: "PATCH", json: { enabled } }),
  createTemplates: () => adminFetch<AdminWhatsAppDTO>("/whatsapp/templates", { method: "POST" }),
  refreshTemplates: () => adminFetch<AdminWhatsAppDTO>("/whatsapp/templates/refresh", { method: "POST" }),
  sendTest: (phone: string) => adminFetch<{ id: number }>("/whatsapp/test", { method: "POST", json: { phone } }),
  testResult: (id: number) => adminFetch<WhatsAppTestDTO>(`/whatsapp/test/${id}`),
};

// Native browser Web Push settings & self-test.
export const adminPushApi = {
  setEnabled: (enabled: boolean) => adminFetch<AdminPushDTO>("/push", { method: "PATCH", json: { enabled } }),
  sendTest: (endpoint?: string) => adminFetch<{ sent: number }>("/push/test", { method: "POST", json: endpoint ? { endpoint } : {} }),
};

"use client";

import { adminFetch } from "@/client/admin-api";
import { prepareUploadImage } from "@/client/image-webp";
import type { MetaCapiStatus, MetaCapiTestResult } from "@/shared/analytics";
import type {
  AdminCity,
  ContactMessageRow,
  DeliverySettings,
  DeliverySettingsPatch,
  FaqInput,
  FaqRow,
  PageDetail,
  PageInput,
  StoreSettings,
  StoreSettingsPatch,
} from "@/shared/content";
import type { DeliveryZoneDetail, DeliveryZoneInput, DeliveryZoneUpdateInput } from "@/shared/delivery";

// Phase 9 admin endpoints (shared/content.ts). Errors surface as ApiError from adminFetch.

export interface ContactMessageList {
  messages: ContactMessageRow[];
  total: number;
  unread: number;
  page: number;
  pageSize: number;
}

export const adminContentApi = {
  createPage: (input: PageInput) => adminFetch<PageDetail>("/pages", { json: input }),
  updatePage: (id: number, input: PageInput) => adminFetch<PageDetail>(`/pages/${id}`, { method: "PATCH", json: input }),
  /** The body cleaned as it would be saved, for the live preview. */
  previewPage: (bodyHtml: string) => adminFetch<{ html: string }>("/pages/preview", { json: { bodyHtml } }),
  deletePage: (id: number) => adminFetch<void>(`/pages/${id}`, { method: "DELETE" }),

  createFaq: (input: FaqInput) => adminFetch<FaqRow>("/faqs", { json: input }),
  updateFaq: (id: number, input: Partial<FaqInput>) => adminFetch<FaqRow>(`/faqs/${id}`, { method: "PATCH", json: input }),
  deleteFaq: (id: number) => adminFetch<void>(`/faqs/${id}`, { method: "DELETE" }),
  reorderFaqs: (ids: number[]) => adminFetch<{ faqs: FaqRow[] }>("/faqs/order", { method: "PATCH", json: { ids } }),

  unreadCount: async () => (await adminFetch<ContactMessageList>("/contact-messages?unread=1&pageSize=1")).unread,
  markMessage: (id: number, isRead: boolean) => adminFetch<ContactMessageRow>(`/contact-messages/${id}`, { method: "PATCH", json: { isRead } }),
  deleteMessage: (id: number) => adminFetch<void>(`/contact-messages/${id}`, { method: "DELETE" }),

  storeSettings: () => adminFetch<StoreSettings>("/settings/store"),
  updateStoreSettings: (patch: StoreSettingsPatch) => adminFetch<StoreSettings>("/settings/store", { method: "PATCH", json: patch }),
  metaCapiStatus: () => adminFetch<MetaCapiStatus>("/settings/store/meta-capi-status"),
  testMetaCapi: () => adminFetch<MetaCapiTestResult>("/settings/store/meta-capi-test", { method: "POST" }),
  uploadLogo: async (file: File) => {
    const body = new FormData();
    body.append("file", await prepareUploadImage(file, { maxWidth: 320 }));
    return adminFetch<StoreSettings>("/settings/store/logo", { body });
  },
  removeLogo: () => adminFetch<StoreSettings>("/settings/store/logo", { method: "DELETE" }),

  updateDeliverySettings: (patch: DeliverySettingsPatch) => adminFetch<DeliverySettings>("/settings/delivery", { method: "PATCH", json: patch }),
  // FR-S.1: delivery zones.
  createZone: (input: DeliveryZoneInput) => adminFetch<DeliveryZoneDetail>("/delivery-zones", { method: "POST", json: input }),
  updateZone: (id: number, input: DeliveryZoneUpdateInput) =>
    adminFetch<DeliveryZoneDetail>(`/delivery-zones/${id}`, { method: "PATCH", json: input }),
  deleteZone: (id: number) => adminFetch<void>(`/delivery-zones/${id}`, { method: "DELETE" }),
  updateCity: (id: number, patch: { codEnabled?: boolean; isActive?: boolean; zoneId?: number | null }) => adminFetch<AdminCity>(`/cities/${id}`, { method: "PATCH", json: patch }),
};

import { z } from "zod";
import type { AdminOrderRow } from "./admin-orders";
import { ga4IdSchema, metaCapiTokenSchema, metaPixelIdSchema, metaTestEventCodeSchema } from "./analytics";
import { pkMobileSchema } from "./phone";

// Phase 9 contract: dashboard, static pages, FAQs, contact messages, store + delivery settings.
// (FR-A1.1, FR-A1.2, FR-11.1, FR-A6.1, FR-A6.2, FR-A6.3 partial). Money in paisa, times unix ms,
// days are Asia/Karachi calendar days (YYYY-MM-DD).

// ── Dashboard: GET /api/admin/dashboard (Staff + Admin) ────────────────────
/**
 * "Sales" = the money orders keep after cancellations, returns and refunds (server/services/sales.ts),
 * by created_at day in Asia/Karachi. Staff gets `sales: null` and `chart[].sales: null`
 * (the server never sends sales figures to Staff, FR-A8.1).
 */
export interface DashboardResult {
  sales: { today: number; month: number } | null;
  orders: { today: number; month: number };
  pendingConfirmation: number;
  /** Active variants at or below inventory.low_stock_threshold. */
  lowStock: number;
  /** Last 30 days including today, oldest first, every day present (zeros filled). */
  chart: Array<{ day: string; orders: number; sales: number | null }>;
  /** Latest 10 orders, newest first. */
  latestOrders: AdminOrderRow[];
}

// ── Static pages ────────────────────────────────────────────────────────────
/** Seeded, can't be deleted (slug fixed too); checkout + footer link to them (NFR-12). */
export const SYSTEM_PAGE_SLUGS = [
  "about-us",
  "shipping-policy",
  "return-exchange-policy",
  "privacy-policy",
  "terms-and-conditions",
] as const;

export const pageInputSchema = z.object({
  title: z.string().trim().min(2, "Enter a title.").max(120),
  /** Optional; generated from the title when empty. Ignored for system pages. */
  slug: z.string().trim().max(80).optional().nullable(),
  /** Sanitized on save (server/lib/sanitize.ts). */
  bodyHtml: z.string().max(100_000),
  metaTitle: z.string().trim().max(70).optional().nullable(),
  metaDescription: z.string().trim().max(170).optional().nullable(),
  isPublished: z.boolean().default(true),
});
export type PageInput = z.input<typeof pageInputSchema>;
export const pagePreviewSchema = pageInputSchema.pick({ bodyHtml: true });

export interface PageRow {
  id: number;
  slug: string;
  title: string;
  isSystem: boolean;
  isPublished: boolean;
  updatedAt: number;
}
export interface PageDetail extends PageRow {
  bodyHtml: string;
  metaTitle: string | null;
  metaDescription: string | null;
  createdAt: number;
}
// Admin (Admin only): GET /api/admin/pages → { pages: PageRow[] }; GET /api/admin/pages/:id → PageDetail;
// POST /api/admin/pages → PageDetail 201; PATCH /api/admin/pages/:id → PageDetail;
// DELETE /api/admin/pages/:id → 204 (409 SYSTEM_PAGE for system pages).
// Public: GET /api/pages/:slug → PublicPage (404 when missing or unpublished).
export interface PublicPage {
  slug: string;
  title: string;
  bodyHtml: string;
  metaTitle: string | null;
  metaDescription: string | null;
  updatedAt: number;
}

// ── FAQs ────────────────────────────────────────────────────────────────────
export const faqInputSchema = z.object({
  question: z.string().trim().min(5, "Enter the question.").max(200),
  /** Plain text; line breaks kept on display. */
  answer: z.string().trim().min(2, "Enter the answer.").max(2000),
  isActive: z.boolean().default(true),
});
export type FaqInput = z.input<typeof faqInputSchema>;
export interface FaqRow {
  id: number;
  question: string;
  answer: string;
  isActive: boolean;
  sortOrder: number;
  updatedAt: number;
}
// Admin (Admin only): GET /api/admin/faqs → { faqs: FaqRow[] } (sort order); GET /:id; POST → 201;
// PATCH /:id; DELETE /:id → 204; PATCH /api/admin/faqs/order { ids: number[] } → { faqs }.
// Public: GET /api/faqs → { faqs: Array<Pick<FaqRow, "id" | "question" | "answer">> } (active only).

// ── Contact ─────────────────────────────────────────────────────────────────
/** POST /api/contact (rate-limited 5 per 10 min per IP; 429 RATE_LIMITED) → 201 { ok: true }. */
export const contactInputSchema = z.object({
  name: z.string().trim().min(2, "Enter your name.").max(80),
  phone: pkMobileSchema,
  email: z.union([z.email("Enter a valid email address.").max(120), z.literal("")]).optional().nullable(),
  message: z.string().trim().min(10, "Write a little more so we can help.").max(2000),
});
export type ContactInput = z.input<typeof contactInputSchema>;

export interface ContactMessageRow {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  message: string;
  isRead: boolean;
  createdAt: number;
  whatsappUrl: string;
  telUrl: string;
}
// Admin (Admin only): GET /api/admin/contact-messages?unread=1&page= →
//   { messages: ContactMessageRow[]; total: number; unread: number; page: number; pageSize: number };
// PATCH /api/admin/contact-messages/:id { isRead: boolean } → ContactMessageRow; DELETE /:id → 204.

// ── Settings ────────────────────────────────────────────────────────────────
/** FR-A6.2 currency format. Applied by formatPKR everywhere via the store config. */
export const CURRENCY_FORMATS = ["Rs.", "Rs", "PKR", "₨"] as const;
export type CurrencyFormat = (typeof CURRENCY_FORMATS)[number];

/**
 * GET · PATCH /api/admin/settings/store (Admin only). PATCH takes any subset; returns the full object.
 * Logo: POST /api/admin/settings/store/logo (multipart "file", same image pipeline/limits as brand logos)
 * → StoreSettings; DELETE /api/admin/settings/store/logo → StoreSettings.
 */
export interface StoreSettings {
  name: string;
  tagline: string;
  logoUrl: string | null;
  phone: string | null;
  whatsapp: string | null;
  whatsappGreeting: string;
  whatsappProductMessage: string;
  email: string | null;
  address: string | null;
  facebook: string | null;
  instagram: string | null;
  tiktok: string | null;
  youtube: string | null;
  currencyFormat: CurrencyFormat;
  /** NFR-11: Google Analytics 4 measurement ID (G-…) and Meta Pixel ID. */
  ga4Id: string | null;
  metaPixelId: string | null;
  /** Masked Meta CAPI access token (e.g. "****ab12"), or null when not configured. Plaintext is never returned. */
  metaCapiTokenMasked: string | null;
  /** Optional Meta Events Manager test_event_code (e.g. TEST12345). Admin-only, never sent to storefront. */
  metaCapiTestCode: string | null;
  allowBackorders: boolean;
  backorderThreshold: number;
}
export const storeSettingsPatchSchema = z
  .object({
    name: z.string().trim().min(1, "Enter the store name.").max(60),
    tagline: z.string().trim().max(120),
    phone: z.string().trim().max(30).nullable(),
    whatsapp: pkMobileSchema.nullable(),
    whatsappGreeting: z.string().trim().max(300),
    whatsappProductMessage: z.string().trim().max(500),
    email: z.email("Enter a valid email address.").nullable(),
    address: z.string().trim().max(300).nullable(),
    facebook: z.url("Enter a full link starting with https://").nullable(),
    instagram: z.url("Enter a full link starting with https://").nullable(),
    tiktok: z.url("Enter a full link starting with https://").nullable(),
    youtube: z.url("Enter a full link starting with https://").nullable(),
    currencyFormat: z.enum(CURRENCY_FORMATS),
    ga4Id: ga4IdSchema.nullable(),
    metaPixelId: metaPixelIdSchema.nullable(),
    metaCapiToken: metaCapiTokenSchema.nullable(),
    metaCapiTestCode: metaTestEventCodeSchema.nullable(),
    allowBackorders: z.boolean(),
    backorderThreshold: z.number().int().min(0).max(10000),
  })
  .partial();
export type StoreSettingsPatch = z.input<typeof storeSettingsPatchSchema>;

/** GET · PATCH /api/admin/settings/delivery (Admin only). Zone fees: shared/delivery.ts. */
export interface DeliverySettings {
  chargeEnabled: boolean;
  standardDeliveryFee: number | null;
  freeAboveEnabled: boolean;
  freeAboveAmount: number | null;
  codEnabled: boolean;
  codMaxOrderValue: number | null;
  openParcelEnabled: boolean;
  openParcelText: string;
  /** FR-R.4: days after delivery a customer can ask for a return or exchange. */
  returnWindowDays: number;
}
export const deliverySettingsPatchSchema = z
  .object({
    chargeEnabled: z.boolean(),
    standardDeliveryFee: z.number().int().nonnegative().nullable(),
    freeAboveEnabled: z.boolean(),
    freeAboveAmount: z.number().int().positive().nullable(),
    codEnabled: z.boolean(),
    codMaxOrderValue: z.number().int().positive().nullable(),
    openParcelEnabled: z.boolean(),
    openParcelText: z.string().trim().min(1, "Enter the open-parcel text.").max(300),
    returnWindowDays: z.number({ message: "Enter the number of days." }).int("Enter whole days.").min(0, "Enter 0 to 90 days.").max(90, "Enter 0 to 90 days."),
  })
  .partial();
export type DeliverySettingsPatch = z.input<typeof deliverySettingsPatchSchema>;

/** COD per city (FR "disable COD per city"): GET /api/admin/cities → { cities: AdminCity[] };
 *  PATCH /api/admin/cities/:id { codEnabled?, isActive?, zoneId? } → AdminCity. Admin only. */
export interface AdminCity {
  id: number;
  name: string;
  province: string;
  codEnabled: boolean;
  isActive: boolean;
  /** Delivery zone; null = the default zone ("All other cities"). */
  zoneId: number | null;
}
export const cityPatchSchema = z
  .object({ codEnabled: z.boolean(), isActive: z.boolean(), zoneId: z.number().int().positive().nullable() })
  .partial()
  .refine((v) => v.codEnabled !== undefined || v.isActive !== undefined || v.zoneId !== undefined, "Nothing to update");

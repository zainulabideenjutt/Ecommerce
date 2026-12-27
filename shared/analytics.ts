import { z } from "zod";

// NFR-11: Google Analytics 4, Meta Pixel and Meta Conversions API (CAPI). IDs are checked strictly
// because they are placed into script URLs or Meta Graph API paths.

/** GA4 web stream measurement ID, e.g. G-AB12CD34EF. */
export const GA4_ID_PATTERN = /^G-[A-Z0-9]{4,20}$/;
/** Meta (Facebook) Pixel ID: digits only. */
export const META_PIXEL_ID_PATTERN = /^\d{6,20}$/;
/** Meta Events Manager Test Event Code, e.g. TEST12345. */
export const META_TEST_EVENT_CODE_PATTERN = /^[A-Za-z0-9_-]{3,64}$/;

export const ga4IdSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(GA4_ID_PATTERN, "Enter the measurement ID, it starts with G- (e.g. G-AB12CD34EF).");
export const metaPixelIdSchema = z.string().trim().regex(META_PIXEL_ID_PATTERN, "Enter the Pixel ID, numbers only.");
export const metaCapiTokenSchema = z
  .string()
  .trim()
  .min(20, "Enter a valid Meta Conversions API access token.")
  .max(512, "Meta Conversions API access token is too long.")
  .refine((v) => !/\s/.test(v), "Access token cannot contain spaces.");
export const metaTestEventCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(META_TEST_EVENT_CODE_PATTERN, "Enter a valid Test Event Code (letters and numbers, e.g. TEST12345).");

/** One product line in an analytics event. Prices in paisa, as everywhere else. */
export interface AnalyticsItem {
  /** Product ID (the same ID in every event, so reports join up). */
  id: number | string;
  name: string;
  price: number;
  quantity?: number;
  category?: string;
  variant?: string;
}

export type WhatsAppContactSource = "product_page" | "sticky_bar" | "product_card" | "floating_button";

export interface WhatsAppContactContext {
  source: WhatsAppContactSource;
  item?: AnalyticsItem;
}

/**
 * Browser-triggered events allowed through POST /api/store/meta-capi.
 * Purchase is intentionally excluded (NFR-15): server-side Purchase events are emitted only when
 * an order is created (COD) or payment is verified (JazzCash / Easypaisa).
 */
export const META_CAPI_CLIENT_EVENTS = ["ViewContent", "AddToCart", "InitiateCheckout", "Contact"] as const;
export type MetaCapiClientEventName = (typeof META_CAPI_CLIENT_EVENTS)[number];

const metaCapiContentItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  quantity: z.number().int().min(1).max(999),
  item_price: z.number().min(0).max(10_000_000).optional(),
});

export const metaCapiEventRequestSchema = z.object({
  eventName: z.enum(META_CAPI_CLIENT_EVENTS),
  eventId: z.string().trim().min(1).max(128),
  eventSourceUrl: z.url().max(1000).optional(),
  value: z.number().min(0).max(100_000_000).optional(),
  currency: z.literal("PKR").optional(),
  contentName: z.string().trim().max(200).optional(),
  contentIds: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
  contents: z.array(metaCapiContentItemSchema).max(50).optional(),
  numItems: z.number().int().min(1).max(999).optional(),
  source: z.string().trim().max(50).optional(),
});
export type MetaCapiEventRequest = z.infer<typeof metaCapiEventRequestSchema>;

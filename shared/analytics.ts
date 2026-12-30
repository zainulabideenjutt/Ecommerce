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

/**
 * Official Meta Pixel base snippet for SSR `<head>` injection (NFR-11).
 * Re-validates `pixelId` against digits-only `META_PIXEL_ID_PATTERN` so untrusted values can
 * never enter inline JS. Generates a shared `eventID` on `window.__zwMetaPageViewId` so the
 * matching server-side CAPI `PageView` deduplicates cleanly, disables automatic `pushState`
 * PageViews so SPA transitions also send deduplicated Pixel + CAPI pairs, and sets
 * `window.__zwMetaPixelId` so client hydration (`startAnalytics`) does not double-fire `init`.
 */
export function buildMetaPixelHeadScript(pixelId: string | null | undefined): string | null {
  const id = pixelId?.trim();
  if (!id || !META_PIXEL_ID_PATTERN.test(id)) return null;
  return (
    "!function(f,b,e,v,n)" +
    "{if(f.fbq)return;n=f.fbq=function(){n.callMethod?" +
    "n.callMethod.apply(n,arguments):n.queue.push(arguments)};" +
    "if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';" +
    "n.disablePushState=!0;n.queue=[];" +
    "var d=0,t,ev=['pointerdown','touchstart','keydown','scroll','mousemove'];" +
    "function go(){if(d)return;d=1;if(t)clearTimeout(t);" +
    "ev.forEach(function(k){f.removeEventListener(k,go)});" +
    "if(b.querySelector('script[src*=\"connect.facebook.net/en_US/fbevents.js\"]'))return;" +
    "var sc=b.createElement(e),s=b.getElementsByTagName(e)[0];sc.async=!0;sc.src=v;" +
    "if(s&&s.parentNode)s.parentNode.insertBefore(sc,s);else b.head&&b.head.appendChild(sc)}" +
    "f.__zwLoadFb=go;" +
    "ev.forEach(function(k){f.addEventListener(k,go,{passive:!0,once:!0})});" +
    "function arm(){if(!d)t=setTimeout(go,4500)}" +
    "if(b.readyState==='complete')arm();else f.addEventListener('load',arm,{once:!0})" +
    "}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');" +
    "var __zwPvId='pv_'+(typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,10));" +
    `fbq('init','${id}');fbq('track','PageView',{},{eventID:__zwPvId});window.__zwMetaPixelId='${id}';window.__zwMetaPageViewId=__zwPvId;`
  );
}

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

export type WhatsAppContactSource = "product_page" | "sticky_bar" | "product_card" | "quick_view" | "floating_button";

export interface WhatsAppContactContext {
  source: WhatsAppContactSource;
  item?: AnalyticsItem;
}

/**
 * Browser-triggered events allowed through POST /api/store/meta-capi.
 * Purchase is intentionally excluded (NFR-15): server-side Purchase events are emitted only when
 * an order is created (COD) or payment is verified (JazzCash / Easypaisa).
 */
export const META_CAPI_CLIENT_EVENTS = ["PageView", "ViewContent", "AddToCart", "InitiateCheckout", "Contact"] as const;
export type MetaCapiClientEventName = (typeof META_CAPI_CLIENT_EVENTS)[number];

export interface MetaCapiFailure {
  id: number;
  eventName: string;
  eventId: string;
  reason: string;
  at: number;
}

export interface MetaCapiStatus {
  configured: boolean;
  testMode: boolean;
  sentCount: number;
  pendingCount: number;
  failedCount: number;
  lastSentAt: number | null;
  recentFailures: MetaCapiFailure[];
}

export interface MetaCapiTestResult {
  ok: boolean;
  pixelId: string;
  eventId: string;
  testMode: boolean;
  testEventCode: string | null;
  eventsReceived: number | null;
  fbtraceId: string | null;
  httpStatus: number;
  errorMessage: string | null;
  errorCode: number | null;
  errorSubcode: number | null;
}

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
  contentCategory: z.string().trim().max(120).optional(),
  contentIds: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
  contents: z.array(metaCapiContentItemSchema).max(50).optional(),
  numItems: z.number().int().min(1).max(999).optional(),
  /** Legacy alias for contentCategory kept for in-flight clients during deploys. */
  source: z.string().trim().max(50).optional(),
});
export type MetaCapiEventRequest = z.infer<typeof metaCapiEventRequestSchema>;

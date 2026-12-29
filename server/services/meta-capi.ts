import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { eq } from "drizzle-orm";
import type { MetaCapiEventRequest } from "@/shared/analytics";
import { paisaToRupees } from "@/shared/money";
import { visibleEmail } from "@/shared/placeholder-email";
import type { Conn, DB } from "../db/client";
import { settings } from "../db/schema";
import { decryptSecret, encryptSecret } from "../lib/crypto";
import { getQueue } from "../queue";
import { drainSoon } from "../queue/drain";
import { PermanentJobError } from "../queue/types";
import { siteUrl } from "./seo";
import { getSettings } from "./settings";

// NFR-11: Server-side Meta Conversions API (CAPI) with Pixel deduplication.
// Access token is stored encrypted (AES-256-GCM, isSecret = true) and never leaves the server.
// All outbound calls go through the Queue ("meta.capi" job) with retry/backoff.

const GRAPH_URL = "https://graph.facebook.com/v27.0";
const TIMEOUT_MS = 10_000;
export const META_CAPI_TOKEN_KEY = "analytics.meta_capi_token";

export interface MetaCapiConfig {
  pixelId: string;
  accessToken: string;
  testEventCode: string | null;
}

export interface MetaCapiUserData {
  em?: string[];
  ph?: string[];
  fn?: string[];
  ln?: string[];
  ct?: string[];
  st?: string[];
  country?: string[];
  external_id?: string[];
  fbp?: string;
  fbc?: string;
  client_ip_address?: string;
  client_user_agent?: string;
}

export interface MetaCapiContentItem {
  id: string;
  quantity: number;
  item_price?: number;
}

export interface MetaCapiCustomData {
  currency?: "PKR";
  value?: number;
  content_type?: "product";
  content_name?: string;
  content_category?: string;
  content_ids?: string[];
  contents?: MetaCapiContentItem[];
  num_items?: number;
  order_id?: string;
}

/** Pre-hashed Meta CAPI event payload stored in the jobs queue (never holds plaintext PII). */
export interface MetaCapiJobPayload {
  event_name: "PageView" | "ViewContent" | "AddToCart" | "InitiateCheckout" | "Contact" | "Purchase";
  event_time: number;
  event_id: string;
  action_source: "website";
  event_source_url?: string;
  user_data: MetaCapiUserData;
  custom_data?: MetaCapiCustomData;
}

export interface MetaBrowserContext {
  ipAddress?: string | null;
  userAgent?: string | null;
  fbp?: string | null;
  fbc?: string | null;
  eventSourceUrl?: string | null;
  userId?: string | null;
  email?: string | null;
  phone?: string | null;
  name?: string | null;
}

export interface OrderPurchaseCapiInput {
  orderNumber: string;
  grandTotal: number;
  customerName: string;
  phone: string;
  email: string | null;
  cityName: string;
  province: string;
  userId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
}

export interface OrderPurchaseCapiItem {
  productId: number | null;
  sku: string;
  unitPrice: number;
  qty: number;
}

// ── Secret storage ──────────────────────────────────────────────────────────

function savedToken(conn: Conn): string {
  const row = conn.select({ value: settings.value }).from(settings).where(eq(settings.key, META_CAPI_TOKEN_KEY)).get();
  if (typeof row?.value !== "string") return "";
  try {
    return decryptSecret(row.value);
  } catch {
    return ""; // APP_ENCRYPTION_KEY changed: token must be re-entered in Settings → Store.
  }
}

export function getMetaCapiTokenMasked(conn: Conn): string | null {
  const token = savedToken(conn);
  return token ? `****${token.slice(-4)}` : null;
}

/** Server-only. Null until both Meta Pixel ID and CAPI Access Token are configured. */
export function getMetaCapiConfig(conn: Conn): MetaCapiConfig | null {
  const s = getSettings(conn, ["analytics.meta_pixel_id", "analytics.meta_capi_test_code"]);
  const pixelId = s["analytics.meta_pixel_id"];
  const accessToken = savedToken(conn);
  if (!pixelId || !accessToken) return null;
  return {
    pixelId,
    accessToken,
    testEventCode: s["analytics.meta_capi_test_code"],
  };
}

/** Saves (encrypted) or clears the Meta CAPI token inside an existing transaction. */
export function saveMetaCapiToken(tx: Conn, token: string | null, actorId: string | null, now = Date.now()): void {
  if (token === null) {
    tx.delete(settings).where(eq(settings.key, META_CAPI_TOKEN_KEY)).run();
    return;
  }
  const row = { value: encryptSecret(token), isSecret: true, updatedBy: actorId, updatedAt: now };
  tx.insert(settings)
    .values({ key: META_CAPI_TOKEN_KEY, createdAt: now, ...row })
    .onConflictDoUpdate({ target: settings.key, set: row })
    .run();
}

// ── Meta CAPI normalization & SHA-256 hashing ───────────────────────────────

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** Extracts Meta's _fbp and _fbc cookies from a raw Cookie header without altering case. */
export function extractMetaCookies(cookieHeader: string | null | undefined): { fbp: string | null; fbc: string | null } {
  if (!cookieHeader) return { fbp: null, fbc: null };
  let fbp: string | null = null;
  let fbc: string | null = null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const raw = part.slice(idx + 1).trim();
    if (!raw || raw.length > 256) continue;
    if (name === "_fbp" && /^fb\.\d+\.\d+\.\d+$/.test(raw)) fbp = raw;
    if (name === "_fbc" && /^fb\.\d+\.\d+\.[A-Za-z0-9_.-]+$/.test(raw)) fbc = raw;
  }
  return { fbp, fbc };
}

/** Meta requires digits only including country code, no "+" or spaces (e.g. "923261628244"). */
export function normalizePhoneForMeta(phone: string | null | undefined): string | null {
  if (!phone) return null;
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("0092") && digits.length === 14) digits = digits.slice(2);
  else if (digits.startsWith("03") && digits.length === 11) digits = `92${digits.slice(1)}`;
  return digits.length >= 10 && digits.length <= 15 ? digits : null;
}

/** Skips internal placeholder emails (*@phone.local) so Meta never receives fake addresses. */
export function normalizeEmailForMeta(email: string | null | undefined): string | null {
  const real = visibleEmail(email);
  if (!real) return null;
  const cleaned = real.trim().toLowerCase();
  return cleaned.includes("@") ? cleaned : null;
}

/** Lowercase, ASCII letters/digits only per Meta CAPI customer information normalization. */
function normalizeGeoOrName(value: string | null | undefined): string | null {
  if (!value) return null;
  const cleaned = value.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  return cleaned.length > 0 ? cleaned : null;
}

export function splitNameForMeta(fullName: string | null | undefined): { fn: string | null; ln: string | null } {
  if (!fullName) return { fn: null, ln: null };
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { fn: null, ln: null };
  const fn = normalizeGeoOrName(parts[0]);
  const ln = parts.length > 1 ? normalizeGeoOrName(parts[parts.length - 1]) : null;
  return { fn, ln };
}

function buildUserData(input: {
  email?: string | null;
  phone?: string | null;
  name?: string | null;
  city?: string | null;
  province?: string | null;
  country?: string | null;
  externalId?: string | null;
  fbp?: string | null;
  fbc?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}): MetaCapiUserData {
  const out: MetaCapiUserData = {};
  const em = normalizeEmailForMeta(input.email);
  if (em) out.em = [sha256Hex(em)];
  const ph = normalizePhoneForMeta(input.phone);
  if (ph) out.ph = [sha256Hex(ph)];
  const { fn, ln } = splitNameForMeta(input.name);
  if (fn) out.fn = [sha256Hex(fn)];
  if (ln) out.ln = [sha256Hex(ln)];
  const ct = normalizeGeoOrName(input.city);
  if (ct) out.ct = [sha256Hex(ct)];
  const st = normalizeGeoOrName(input.province);
  if (st) out.st = [sha256Hex(st)];
  const country = normalizeGeoOrName(input.country);
  if (country) out.country = [sha256Hex(country)];
  const ext = input.externalId?.trim();
  if (ext) out.external_id = [sha256Hex(ext)];
  if (input.fbp) out.fbp = input.fbp;
  if (input.fbc) out.fbc = input.fbc;
  const ip = input.ipAddress?.trim();
  if (ip && isIP(ip)) out.client_ip_address = ip;
  if (input.userAgent) out.client_user_agent = input.userAgent.slice(0, 500);
  return out;
}

const rupees = (paisa: number) => paisaToRupees(Math.max(0, Math.round(paisa)));

// ── Event builders & queue enqueue ──────────────────────────────────────────

export function buildOrderPurchaseCapiPayload(
  order: OrderPurchaseCapiInput,
  items: readonly OrderPurchaseCapiItem[],
  meta: Pick<MetaBrowserContext, "fbp" | "fbc" | "eventSourceUrl" | "ipAddress" | "userAgent"> = {},
  now = Date.now(),
): MetaCapiJobPayload {
  const contents: MetaCapiContentItem[] = items.map((item) => ({
    id: String(item.productId ?? item.sku),
    quantity: item.qty,
    item_price: rupees(item.unitPrice),
  }));
  const numItems = items.reduce((sum, item) => sum + item.qty, 0);
  const baseUrl = siteUrl().replace(/\/$/, "");

  return {
    event_name: "Purchase",
    event_time: Math.floor(now / 1000),
    // Matches client/analytics.ts { eventID: order.orderNumber } so Meta deduplicates Pixel + CAPI.
    event_id: order.orderNumber,
    action_source: "website",
    event_source_url: meta.eventSourceUrl || `${baseUrl}/orders/${encodeURIComponent(order.orderNumber)}`,
    user_data: buildUserData({
      email: order.email,
      phone: order.phone,
      name: order.customerName,
      city: order.cityName,
      province: order.province,
      country: "pk",
      externalId: order.userId ?? normalizePhoneForMeta(order.phone),
      fbp: meta.fbp,
      fbc: meta.fbc,
      ipAddress: meta.ipAddress ?? order.ipAddress,
      userAgent: meta.userAgent ?? order.userAgent,
    }),
    custom_data: {
      currency: "PKR",
      value: rupees(order.grandTotal),
      content_type: "product",
      content_ids: contents.map((c) => c.id),
      contents,
      num_items: numItems,
      order_id: order.orderNumber,
    },
  };
}

export function enqueueMetaCapiEvent(conn: Conn, payload: MetaCapiJobPayload): boolean {
  if (!getMetaCapiConfig(conn)) return false;
  void getQueue()
    .enqueue<MetaCapiJobPayload>("meta.capi", payload, { maxAttempts: 4 })
    .then(() => drainSoon())
    .catch(() => {});
  return true;
}

/** Queues a server-side Purchase CAPI event for a completed COD or verified-paid order. */
export function enqueueOrderPurchaseCapi(
  conn: Conn,
  order: OrderPurchaseCapiInput,
  items: readonly OrderPurchaseCapiItem[],
  meta: Pick<MetaBrowserContext, "fbp" | "fbc" | "eventSourceUrl" | "ipAddress" | "userAgent"> = {},
  now = Date.now(),
): boolean {
  if (!getMetaCapiConfig(conn)) return false;
  return enqueueMetaCapiEvent(conn, buildOrderPurchaseCapiPayload(order, items, meta, now));
}

/** Queues a browser-initiated funnel CAPI event (ViewContent, AddToCart, InitiateCheckout, Contact). */
export function enqueueStorefrontCapiEvent(
  conn: Conn,
  input: MetaCapiEventRequest,
  meta: MetaBrowserContext = {},
  now = Date.now(),
): boolean {
  if (!getMetaCapiConfig(conn)) return false;
  const userData = buildUserData({
    email: meta.email,
    phone: meta.phone,
    name: meta.name,
    externalId: meta.userId,
    fbp: meta.fbp,
    fbc: meta.fbc,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
  // Meta requires at least one user_data parameter for website CAPI events.
  if (Object.keys(userData).length === 0) return false;

  const customData: MetaCapiCustomData = {};
  if (input.currency) customData.currency = input.currency;
  if (input.value !== undefined) customData.value = input.value;
  if (input.contentName) customData.content_name = input.contentName;
  const contentCategory = input.contentCategory ?? input.source;
  if (contentCategory) customData.content_category = contentCategory;
  if (input.contentIds?.length) {
    customData.content_type = "product";
    customData.content_ids = input.contentIds;
  }
  if (input.contents?.length) {
    customData.content_type = "product";
    customData.contents = input.contents;
  }
  if (input.numItems !== undefined) customData.num_items = input.numItems;

  const payload: MetaCapiJobPayload = {
    event_name: input.eventName,
    event_time: Math.floor(now / 1000),
    event_id: input.eventId,
    action_source: "website",
    event_source_url: input.eventSourceUrl ?? meta.eventSourceUrl ?? siteUrl(),
    user_data: userData,
    ...(Object.keys(customData).length > 0 ? { custom_data: customData } : {}),
  };
  return enqueueMetaCapiEvent(conn, payload);
}

// ── Worker handler ──────────────────────────────────────────────────────────

export interface MetaCapiDeps {
  fetchFn?: typeof fetch;
}

/** Queue job handler ("meta.capi"): posts the event to Meta Conversions API. */
export async function processMetaCapiJob(
  db: DB,
  payload: MetaCapiJobPayload,
  deps: MetaCapiDeps = {},
): Promise<void> {
  const config = getMetaCapiConfig(db);
  if (!config) return;

  const body: Record<string, unknown> = {
    data: [payload],
    access_token: config.accessToken,
  };
  if (config.testEventCode) {
    body.test_event_code = config.testEventCode;
  }

  const fetchFn = deps.fetchFn ?? fetch;
  const url = `${GRAPH_URL}/${encodeURIComponent(config.pixelId)}/events`;
  let res: Response;
  try {
    res = await fetchFn(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new Error(`Meta CAPI request failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  if (res.ok) return;

  const errJson = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number; is_transient?: boolean } };
  const message = errJson.error?.message || `Meta CAPI HTTP ${res.status}`;
  const retryable = res.status >= 500 || res.status === 429 || Boolean(errJson.error?.is_transient);
  if (retryable) throw new Error(message);
  throw new PermanentJobError(message);
}

import type { AnalyticsItem, MetaCapiEventRequest, WhatsAppContactContext } from "@/shared/analytics";
import { paisaToRupees } from "@/shared/money";
import type { OrderDetail } from "@/shared/orders";

// NFR-11: Google Analytics 4 (gtag.js) and Meta Pixel (fbevents.js), set up the way their
// official snippets do it: a queueing stub first, the library script loads after hydration.
// Page views: GA4 "enhanced measurement" and the Pixel both follow client-side navigation
// themselves, so only the shop events are sent from here.

type Fn = (...args: unknown[]) => void;
type Fbq = Fn & { callMethod?: Fn; queue: unknown[]; push: Fbq; loaded: boolean; version: string; disablePushState?: boolean };

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: Fn;
    fbq?: Fbq;
    _fbq?: Fbq;
    __zwMetaPixelId?: string;
    __zwMetaPageViewId?: string;
    __zwLoadFb?: () => void;
  }
}

export interface AnalyticsConfig {
  ga4Id: string | null;
  metaPixelId: string | null;
}

const CURRENCY = "PKR";
const PURCHASE_KEY = "zw-analytics-purchase:";

const INTERACTION_EVENTS = ["pointerdown", "touchstart", "keydown", "scroll", "mousemove"] as const;
const SCRIPT_FALLBACK_DELAY_MS = 4500;

let state: "pending" | "on" | "off" = "pending";
let activeGa4Id: string | null = null;
let activeMetaPixelId: string | null = null;
let lastTrackedPath: string | null = null;
let queue: Array<() => void> = [];
let externalScriptsScheduled = false;
let externalScriptsLoaded = false;
let scriptFallbackTimer: number | null = null;
let scriptLoadHandler: (() => void) | null = null;
let scriptInteractionHandler: (() => void) | null = null;
/** Fallback when localStorage is blocked (private mode): at least once per page load. */
const sentThisLoad = new Set<string>();
/** Prevents relaying the same SSR PageView eventId to CAPI more than once. */
const sentPageViewCapiIds = new Set<string>();

function cancelExternalScriptSchedule(): void {
  if (scriptFallbackTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(scriptFallbackTimer);
  }
  scriptFallbackTimer = null;
  if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
    if (scriptInteractionHandler) {
      for (const evt of INTERACTION_EVENTS) window.removeEventListener(evt, scriptInteractionHandler);
    }
    if (scriptLoadHandler) window.removeEventListener("load", scriptLoadHandler);
  }
  scriptInteractionHandler = null;
  scriptLoadHandler = null;
  externalScriptsScheduled = false;
}

function injectScriptOnce(src: string, matchSubstring: string): void {
  if (typeof document === "undefined" || typeof document.createElement !== "function") return;
  if (typeof document.querySelector === "function" && document.querySelector(`script[src*="${matchSubstring}"]`)) return;
  const script = document.createElement("script");
  script.async = true;
  script.src = src;
  const firstScript = typeof document.getElementsByTagName === "function" ? document.getElementsByTagName("script")[0] : undefined;
  if (firstScript?.parentNode) firstScript.parentNode.insertBefore(script, firstScript);
  else document.head?.appendChild(script);
}

/** Loads GA4 and Meta Pixel external scripts immediately (safe to call multiple times). */
export function loadExternalScriptsNow(): void {
  if (typeof window === "undefined" || isAdminPath() || state === "off") return;
  cancelExternalScriptSchedule();
  if (externalScriptsLoaded) return;
  externalScriptsLoaded = true;
  if (activeGa4Id) {
    const gaSrc = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(activeGa4Id)}`;
    injectScriptOnce(gaSrc, "googletagmanager.com/gtag/js");
  }
  if (activeMetaPixelId) {
    if (typeof window.__zwLoadFb === "function") window.__zwLoadFb();
    else injectScriptOnce("https://connect.facebook.net/en_US/fbevents.js", "connect.facebook.net/en_US/fbevents.js");
  }
}

function scheduleExternalScripts(): void {
  if (typeof window === "undefined" || externalScriptsLoaded || externalScriptsScheduled) return;
  if (typeof window.addEventListener !== "function") return;
  externalScriptsScheduled = true;
  const onInteract = () => loadExternalScriptsNow();
  scriptInteractionHandler = onInteract;
  for (const evt of INTERACTION_EVENTS) {
    window.addEventListener(evt, onInteract, { passive: true, once: true });
  }
  const armTimer = () => {
    if (externalScriptsLoaded) return;
    if (scriptFallbackTimer !== null) return;
    scriptFallbackTimer = window.setTimeout(loadExternalScriptsNow, SCRIPT_FALLBACK_DELAY_MS);
  };
  if (typeof document !== "undefined" && document.readyState === "complete") {
    armTimer();
  } else {
    scriptLoadHandler = armTimer;
    window.addEventListener("load", armTimer, { once: true });
  }
}

function isAdminPath(): boolean {
  return typeof window !== "undefined" && Boolean(window.location?.pathname?.startsWith("/admin"));
}

/**
 * Persists Meta's click ID (`?fbclid=...`) into the first-party `_fbc` cookie so both the browser
 * Pixel and server-side CAPI receive it on checkout and funnel requests (never alters fbclid case).
 */
function ensureFbcCookie(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const search = window.location?.search;
  if (!search || !search.includes("fbclid=")) return;
  const fbclid = new URLSearchParams(search).get("fbclid")?.trim();
  if (!fbclid || fbclid.length > 200 || !/^[A-Za-z0-9_.-]+$/.test(fbclid)) return;
  const existing = document.cookie
    .split(";")
    .map((p) => p.trim())
    .find((p) => p.startsWith("_fbc="))
    ?.slice(5);
  if (existing && existing.endsWith(`.${fbclid}`)) return;
  const fbc = `fb.1.${Date.now()}.${fbclid}`;
  const secure = window.location?.protocol === "https:" ? "; Secure" : "";
  document.cookie = `_fbc=${fbc}; path=/; max-age=7776000; SameSite=Lax${secure}`;
}

function makeEventId(prefix: string): string {
  const uuid = typeof globalThis.crypto?.randomUUID === "function" ? globalThis.crypto.randomUUID() : null;
  if (uuid) return `${prefix}_${uuid}`;
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function currentSourceUrl(): string | undefined {
  const href = typeof window !== "undefined" ? window.location?.href : undefined;
  return href && /^https?:\/\//.test(href) ? href : undefined;
}

/** Non-blocking server-side CAPI relay for funnel events (Purchase is emitted server-side only). */
function sendMetaCapi(payload: MetaCapiEventRequest): void {
  if (!activeMetaPixelId || typeof window === "undefined" || isAdminPath()) return;
  const fetchFn = (window as unknown as { fetch?: typeof fetch }).fetch;
  if (typeof fetchFn !== "function") return;
  const eventSourceUrl = payload.eventSourceUrl ?? currentSourceUrl();
  const body = JSON.stringify(eventSourceUrl ? { ...payload, eventSourceUrl } : payload);
  void fetchFn("/api/store/meta-capi", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true,
    credentials: "same-origin",
  }).catch(() => {});
}

/** Installs the gtag / fbq stubs once per page load and sends anything queued before that. */
export function startAnalytics(config: AnalyticsConfig): void {
  if (typeof window === "undefined") return;
  if (isAdminPath() || (!config.ga4Id && !config.metaPixelId)) {
    state = "off";
    queue = [];
    return;
  }
  if (state === "on" && activeGa4Id === config.ga4Id && activeMetaPixelId === config.metaPixelId) return;
  activeGa4Id = config.ga4Id;
  activeMetaPixelId = config.metaPixelId;
  if (config.metaPixelId) ensureFbcCookie();
  if (config.ga4Id) {
    (window as unknown as Record<string, unknown>)[`ga-disable-${config.ga4Id}`] = false;
    window.dataLayer = window.dataLayer || [];
    // gtag.js reads the `arguments` object itself, as in Google's snippet.
    window.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer!.push(arguments);
    };
    window.gtag("js", new Date());
    window.gtag("config", config.ga4Id);
  }
  if (config.metaPixelId) {
    const alreadyInitialized = window.__zwMetaPixelId === config.metaPixelId && typeof window.fbq === "function";
    if (!alreadyInitialized) {
      if (!window.fbq) {
        const n = function fbq() {
          // eslint-disable-next-line prefer-rest-params
          if (n.callMethod) n.callMethod.apply(n, arguments as unknown as unknown[]);
          // eslint-disable-next-line prefer-rest-params
          else n.queue.push(arguments);
        } as Fbq;
        n.push = n;
        n.loaded = true;
        n.version = "2.0";
        n.disablePushState = true;
        n.queue = [];
        window.fbq = n;
        if (!window._fbq) window._fbq = n;
      } else {
        window.fbq.disablePushState = true;
      }
      const pvId = makeEventId("pv");
      window.fbq("init", config.metaPixelId);
      window.fbq("track", "PageView", {}, { eventID: pvId });
      window.__zwMetaPixelId = config.metaPixelId;
      window.__zwMetaPageViewId = pvId;
      sentPageViewCapiIds.add(pvId);
      sendMetaCapi({ eventName: "PageView", eventId: pvId });
    } else {
      window.fbq!.disablePushState = true;
      const pvId = window.__zwMetaPageViewId ?? makeEventId("pv");
      window.__zwMetaPageViewId = pvId;
      if (!sentPageViewCapiIds.has(pvId)) {
        sentPageViewCapiIds.add(pvId);
        sendMetaCapi({ eventName: "PageView", eventId: pvId });
      }
    }
  }
  state = "on";
  scheduleExternalScripts();
  if (lastTrackedPath === null && typeof window !== "undefined") {
    lastTrackedPath = window.location?.pathname ?? null;
  }
  const pending = queue;
  queue = [];
  for (const send of pending) send();
}

/** Sends a deduplicated browser Pixel + server CAPI PageView on SPA route transitions. */
export function trackPageView(): void {
  send(() => {
    if (!activeMetaPixelId) return;
    ensureFbcCookie();
    const eventId = makeEventId("pv");
    window.__zwMetaPageViewId = eventId;
    sentPageViewCapiIds.add(eventId);
    fb("PageView", {}, { eventID: eventId });
    sendMetaCapi({ eventName: "PageView", eventId });
  });
}

/** Tracks SPA route changes globally across layout groups (e.g. (store) ↔ (checkout)). */
export function trackRouteChange(pathname: string): void {
  if (typeof window === "undefined" || isAdminPath()) return;
  if (lastTrackedPath === null) {
    lastTrackedPath = pathname;
    return;
  }
  if (lastTrackedPath === pathname) return;
  lastTrackedPath = pathname;
  if (activeGa4Id && typeof window.gtag === "function") {
    window.gtag("event", "page_view", {
      page_path: pathname,
      page_location: window.location?.href,
    });
  }
  trackPageView();
}

/** Stops GA4 and Meta Pixel if previously loaded in the same tab (e.g. storefront → /admin SPA nav). */
export function disableAnalyticsForAdmin(ga4Id?: string | null): void {
  cancelExternalScriptSchedule();
  state = "off";
  activeMetaPixelId = null;
  lastTrackedPath = null;
  queue = [];
  if (typeof window === "undefined") return;
  const id = ga4Id ?? activeGa4Id;
  if (id) {
    (window as unknown as Record<string, unknown>)[`ga-disable-${id}`] = true;
  }
  if (window.gtag) {
    window.gtag = () => {};
  }
  if (window.fbq) {
    const noop = (() => {}) as Fbq;
    noop.push = noop;
    noop.loaded = true;
    noop.version = "2.0";
    noop.queue = [];
    window.fbq = noop;
  }
  window.__zwMetaPixelId = undefined;
  window.__zwMetaPageViewId = undefined;
}

/** Test helper: forget the set-up so the next startAnalytics() runs again. */
export function resetAnalyticsForTests(): void {
  cancelExternalScriptSchedule();
  externalScriptsLoaded = false;
  state = "pending";
  activeGa4Id = null;
  activeMetaPixelId = null;
  lastTrackedPath = null;
  queue = [];
  sentThisLoad.clear();
  sentPageViewCapiIds.clear();
  if (typeof window !== "undefined") {
    window.__zwMetaPixelId = undefined;
    window.__zwMetaPageViewId = undefined;
    window.__zwLoadFb = undefined;
  }
}

function send(fn: () => void): void {
  if (typeof window === "undefined" || state === "off" || isAdminPath()) return;
  if (state === "pending") queue.push(fn);
  else fn();
}

function ga(name: string, params: Record<string, unknown>): void {
  window.gtag?.("event", name, params);
}

function fb(name: string, params: Record<string, unknown>, options?: { eventID: string }): void {
  if (!window.fbq) return;
  if (options) window.fbq("track", name, params, options);
  else window.fbq("track", name, params);
}

const rupees = (paisa: number) => paisaToRupees(Math.max(0, Math.round(paisa)));

function gaItem(item: AnalyticsItem) {
  return {
    item_id: String(item.id),
    item_name: item.name,
    price: rupees(item.price),
    quantity: item.quantity ?? 1,
    ...(item.category ? { item_category: item.category } : {}),
    ...(item.variant ? { item_variant: item.variant } : {}),
  };
}

function totalOf(items: AnalyticsItem[]): number {
  return items.reduce((sum, i) => sum + i.price * (i.quantity ?? 1), 0);
}

function fbContents(items: AnalyticsItem[]) {
  return {
    content_ids: items.map((i) => String(i.id)),
    contents: items.map((i) => ({ id: String(i.id), quantity: i.quantity ?? 1, item_price: rupees(i.price) })),
    content_type: "product",
  };
}

export function trackViewItem(item: AnalyticsItem): void {
  send(() => {
    const value = rupees(item.price);
    const eventId = makeEventId("vc");
    const contents = fbContents([{ ...item, quantity: 1 }]);
    ga("view_item", { currency: CURRENCY, value, items: [gaItem({ ...item, quantity: 1 })] });
    fb(
      "ViewContent",
      {
        ...contents,
        content_name: item.name,
        ...(item.category ? { content_category: item.category } : {}),
        value,
        currency: CURRENCY,
      },
      { eventID: eventId },
    );
    sendMetaCapi({
      eventName: "ViewContent",
      eventId,
      contentName: item.name,
      ...(item.category ? { contentCategory: item.category } : {}),
      contentIds: contents.content_ids,
      contents: contents.contents,
      value,
      currency: CURRENCY,
    });
  });
}

export function trackAddToCart(item: AnalyticsItem): void {
  send(() => {
    loadExternalScriptsNow();
    const value = rupees(totalOf([item]));
    const eventId = makeEventId("atc");
    const contents = fbContents([item]);
    ga("add_to_cart", { currency: CURRENCY, value, items: [gaItem(item)] });
    fb(
      "AddToCart",
      {
        ...contents,
        content_name: item.name,
        ...(item.category ? { content_category: item.category } : {}),
        value,
        currency: CURRENCY,
      },
      { eventID: eventId },
    );
    sendMetaCapi({
      eventName: "AddToCart",
      eventId,
      contentName: item.name,
      ...(item.category ? { contentCategory: item.category } : {}),
      contentIds: contents.content_ids,
      contents: contents.contents,
      numItems: item.quantity ?? 1,
      value,
      currency: CURRENCY,
    });
  });
}

export function trackBeginCheckout(items: AnalyticsItem[], value: number): void {
  if (items.length === 0) return;
  send(() => {
    loadExternalScriptsNow();
    const eventId = makeEventId("ic");
    const contents = fbContents(items);
    const numItems = items.reduce((n, i) => n + (i.quantity ?? 1), 0);
    const rupeesValue = rupees(value);
    ga("begin_checkout", { currency: CURRENCY, value: rupeesValue, items: items.map(gaItem) });
    fb(
      "InitiateCheckout",
      {
        ...contents,
        num_items: numItems,
        value: rupeesValue,
        currency: CURRENCY,
      },
      { eventID: eventId },
    );
    sendMetaCapi({
      eventName: "InitiateCheckout",
      eventId,
      contentIds: contents.content_ids,
      contents: contents.contents,
      numItems,
      value: rupeesValue,
      currency: CURRENCY,
    });
  });
}

/**
 * Tracks a shopper clicking a WhatsApp Order / Chat CTA so Meta attributes WhatsApp leads instead
 * of treating the visit as a bounce. Fires both browser Pixel and keepalive server-side CAPI.
 */
export function trackWhatsAppContact(ctx: WhatsAppContactContext): void {
  send(() => {
    loadExternalScriptsNow();
    const eventId = makeEventId("wa");
    const item = ctx.item;
    if (item) {
      const qty = item.quantity ?? 1;
      const line: AnalyticsItem = { ...item, quantity: qty };
      const value = rupees(totalOf([line]));
      const contents = fbContents([line]);
      ga("generate_lead", { method: "whatsapp", source: ctx.source, currency: CURRENCY, value, items: [gaItem(line)] });
      fb(
        "Contact",
        { ...contents, content_name: item.name, content_category: ctx.source, value, currency: CURRENCY },
        { eventID: eventId },
      );
      sendMetaCapi({
        eventName: "Contact",
        eventId,
        contentName: item.name,
        contentCategory: ctx.source,
        contentIds: contents.content_ids,
        contents: contents.contents,
        value,
        currency: CURRENCY,
      });
    } else {
      ga("generate_lead", { method: "whatsapp", source: ctx.source });
      fb("Contact", { content_name: "WhatsApp Chat", content_category: ctx.source }, { eventID: eventId });
      sendMetaCapi({
        eventName: "Contact",
        eventId,
        contentName: "WhatsApp Chat",
        contentCategory: ctx.source,
      });
    }
  });
}

/** A purchase counts once the order stands: cash on delivery, or an online payment that is paid. */
export function isPurchaseComplete(order: Pick<OrderDetail, "status" | "paymentMethod" | "paymentStatus">): boolean {
  if (order.status === "cancelled") return false;
  return order.paymentMethod === "cod" || order.paymentStatus === "paid";
}

function purchaseAlreadySent(orderNumber: string): boolean {
  if (sentThisLoad.has(orderNumber)) return true;
  try {
    return window.localStorage.getItem(PURCHASE_KEY + orderNumber) !== null;
  } catch {
    return false;
  }
}

function markPurchaseSent(orderNumber: string): void {
  sentThisLoad.add(orderNumber);
  try {
    window.localStorage.setItem(PURCHASE_KEY + orderNumber, String(Date.now()));
  } catch {
    // Storage blocked: the in-memory set still stops repeats on this page load.
  }
}

/**
 * Purchase, once per order: a reload or a second visit to the order page sends nothing.
 * GA4 also de-duplicates on transaction_id and Meta on eventID, both the order number.
 */
export function trackPurchase(
  order: Pick<
    OrderDetail,
    "orderNumber" | "status" | "paymentMethod" | "paymentStatus" | "items" | "grandTotal" | "taxTotal" | "deliveryFee" | "couponCode"
  >,
): void {
  if (!isPurchaseComplete(order)) return;
  send(() => {
    loadExternalScriptsNow();
    if (purchaseAlreadySent(order.orderNumber)) return;
    markPurchaseSent(order.orderNumber);
    const items: AnalyticsItem[] = order.items.map((i) => ({
      id: i.productId ?? i.sku,
      name: i.productName,
      price: i.unitPrice,
      quantity: i.quantity,
      variant: i.variantLabel || undefined,
    }));
    const value = rupees(order.grandTotal);
    ga("purchase", {
      transaction_id: order.orderNumber,
      currency: CURRENCY,
      value,
      tax: rupees(order.taxTotal),
      shipping: rupees(order.deliveryFee),
      ...(order.couponCode ? { coupon: order.couponCode } : {}),
      items: items.map(gaItem),
    });
    fb("Purchase", { ...fbContents(items), num_items: items.reduce((n, i) => n + (i.quantity ?? 1), 0), value, currency: CURRENCY }, { eventID: order.orderNumber });
  });
}

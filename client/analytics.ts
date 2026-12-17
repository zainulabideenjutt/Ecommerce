import type { AnalyticsItem } from "@/shared/analytics";
import { paisaToRupees } from "@/shared/money";
import type { OrderDetail } from "@/shared/orders";

// NFR-11: Google Analytics 4 (gtag.js) and Meta Pixel (fbevents.js), set up the way their
// official snippets do it: a queueing stub first, the library script loads after hydration.
// Page views: GA4 "enhanced measurement" and the Pixel both follow client-side navigation
// themselves, so only the shop events are sent from here.

type Fn = (...args: unknown[]) => void;
type Fbq = Fn & { callMethod?: Fn; queue: unknown[]; push: Fbq; loaded: boolean; version: string };

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: Fn;
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

export interface AnalyticsConfig {
  ga4Id: string | null;
  metaPixelId: string | null;
}

const CURRENCY = "PKR";
const PURCHASE_KEY = "zw-analytics-purchase:";

let state: "pending" | "on" | "off" = "pending";
let activeGa4Id: string | null = null;
let queue: Array<() => void> = [];
/** Fallback when localStorage is blocked (private mode): at least once per page load. */
const sentThisLoad = new Set<string>();

function isAdminPath(): boolean {
  return typeof window !== "undefined" && Boolean(window.location?.pathname?.startsWith("/admin"));
}

/** Installs the gtag / fbq stubs once per page load and sends anything queued before that. */
export function startAnalytics(config: AnalyticsConfig): void {
  if (state !== "pending" || typeof window === "undefined") return;
  if (isAdminPath() || (!config.ga4Id && !config.metaPixelId)) {
    state = "off";
    queue = [];
    return;
  }
  activeGa4Id = config.ga4Id;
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
    if (!window.fbq) {
      const n = function fbq(...args: unknown[]) {
        if (n.callMethod) n.callMethod(...args);
        else n.queue.push(args);
      } as Fbq;
      n.push = n;
      n.loaded = true;
      n.version = "2.0";
      n.queue = [];
      window.fbq = n;
      if (!window._fbq) window._fbq = n;
    }
    window.fbq("init", config.metaPixelId);
    window.fbq("track", "PageView");
  }
  state = "on";
  const pending = queue;
  queue = [];
  for (const send of pending) send();
}

/** Stops GA4 and Meta Pixel if previously loaded in the same tab (e.g. storefront → /admin SPA nav). */
export function disableAnalyticsForAdmin(ga4Id?: string | null): void {
  state = "off";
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
}

/** Test helper: forget the set-up so the next startAnalytics() runs again. */
export function resetAnalyticsForTests(): void {
  state = "pending";
  activeGa4Id = null;
  queue = [];
  sentThisLoad.clear();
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
    ga("view_item", { currency: CURRENCY, value, items: [gaItem({ ...item, quantity: 1 })] });
    fb("ViewContent", { ...fbContents([{ ...item, quantity: 1 }]), content_name: item.name, value, currency: CURRENCY });
  });
}

export function trackAddToCart(item: AnalyticsItem): void {
  send(() => {
    const value = rupees(totalOf([item]));
    ga("add_to_cart", { currency: CURRENCY, value, items: [gaItem(item)] });
    fb("AddToCart", { ...fbContents([item]), content_name: item.name, value, currency: CURRENCY });
  });
}

export function trackBeginCheckout(items: AnalyticsItem[], value: number): void {
  if (items.length === 0) return;
  send(() => {
    ga("begin_checkout", { currency: CURRENCY, value: rupees(value), items: items.map(gaItem) });
    fb("InitiateCheckout", {
      ...fbContents(items),
      num_items: items.reduce((n, i) => n + (i.quantity ?? 1), 0),
      value: rupees(value),
      currency: CURRENCY,
    });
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

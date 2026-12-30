import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  disableAnalyticsForAdmin,
  isPurchaseComplete,
  resetAnalyticsForTests,
  startAnalytics,
  trackAddToCart,
  trackBeginCheckout,
  trackPageView,
  trackPurchase,
  trackViewItem,
  trackWhatsAppContact,
} from "@/client/analytics";
import { buildMetaPixelHeadScript } from "@/shared/analytics";
import nextConfig from "../../next.config";
import type { OrderDetail } from "@/shared/orders";

// NFR-11: GA4 + Meta Pixel events; the purchase event fires once per order.

type Call = unknown[];
let gaCalls: Call[];
let fbCalls: Call[];
let storage: Map<string, string>;

function fakeWindow() {
  storage = new Map();
  const w = {
    dataLayer: [] as unknown[],
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => void storage.set(k, v),
    },
  };
  (globalThis as unknown as { window: unknown }).window = w;
  return w;
}

/** Events GA4 got (dataLayer holds `arguments` objects, like the real snippet). */
const gaEvents = () => gaCalls.filter((c) => c[0] === "event").map((c) => c[1]);
const fbEvents = () => fbCalls.filter((c) => c[0] === "track").map((c) => c[1]);

function start(ga4Id: string | null = "G-TEST1234", metaPixelId: string | null = "1234567890") {
  startAnalytics({ ga4Id, metaPixelId });
  const w = (globalThis as unknown as { window: { dataLayer: IArguments[]; fbq?: { queue: Call[] } } }).window;
  gaCalls = w.dataLayer.map((a) => Array.from(a));
  fbCalls = w.fbq ? w.fbq.queue : [];
}
function refresh() {
  const w = (globalThis as unknown as { window: { dataLayer: IArguments[]; fbq?: { queue: Call[] } } }).window;
  gaCalls = w.dataLayer.map((a) => Array.from(a));
  fbCalls = w.fbq ? w.fbq.queue : [];
}

const order = (over: Partial<OrderDetail> = {}) =>
  ({
    orderNumber: "ZW-10001",
    status: "pending",
    paymentMethod: "cod",
    paymentStatus: "unpaid",
    items: [
      { productId: 7, sku: "NZ-M", productName: "Navy Zip Up", variantLabel: "M / Navy", unitPrice: 349_900, quantity: 2 },
    ],
    grandTotal: 719_800,
    taxTotal: 0,
    deliveryFee: 20_000,
    couponCode: null,
    ...over,
  }) as OrderDetail;

beforeEach(() => {
  resetAnalyticsForTests();
  fakeWindow();
});
afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
});

describe("analytics events", () => {
  it("sends view, add-to-cart and purchase in rupees to GA4 and the Pixel", () => {
    start();
    trackViewItem({ id: 7, name: "Navy Zip Up", price: 349_900, category: "Men" });
    trackAddToCart({ id: 7, name: "Navy Zip Up", price: 349_900, quantity: 2, variant: "M / Navy" });
    trackPurchase(order());
    refresh();
    expect(gaCalls.some((c) => c[0] === "config" && c[1] === "G-TEST1234")).toBe(true);
    expect(gaEvents()).toEqual(["view_item", "add_to_cart", "purchase"]);
    expect(fbEvents()).toEqual(["PageView", "ViewContent", "AddToCart", "Purchase"]);

    const purchase = gaCalls.find((c) => c[1] === "purchase")![2] as Record<string, unknown>;
    expect(purchase).toMatchObject({ transaction_id: "ZW-10001", currency: "PKR", value: 7198, shipping: 200 });
    expect(purchase.items).toEqual([{ item_id: "7", item_name: "Navy Zip Up", price: 3499, quantity: 2, item_variant: "M / Navy" }]);
    const fbPurchase = fbCalls.find((c) => c[1] === "Purchase")!;
    expect(fbPurchase[2]).toMatchObject({ value: 7198, currency: "PKR", content_ids: ["7"], num_items: 2 });
    expect(fbPurchase[3]).toEqual({ eventID: "ZW-10001" });
    const add = gaCalls.find((c) => c[1] === "add_to_cart")![2] as Record<string, unknown>;
    expect(add.value).toBe(6998);
  });

  it("fires the purchase event once per order, even after a reload", () => {
    start();
    trackPurchase(order());
    trackPurchase(order());
    // Reload: new page, same browser storage.
    resetAnalyticsForTests();
    const kept = new Map(storage);
    fakeWindow();
    for (const [k, v] of kept) storage.set(k, v);
    start();
    trackPurchase(order());
    refresh();
    expect(gaEvents()).toEqual([]);
    expect(fbEvents()).toEqual(["PageView"]);
    expect(kept.size).toBe(1);

    trackPurchase(order({ orderNumber: "ZW-10002" }));
    refresh();
    expect(gaEvents()).toEqual(["purchase"]);
  });

  it("still fires once per page when storage is blocked", () => {
    const w = fakeWindow() as unknown as { localStorage: unknown };
    w.localStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    start();
    trackPurchase(order());
    trackPurchase(order());
    refresh();
    expect(gaEvents()).toEqual(["purchase"]);
  });

  it("waits for an unpaid online order, and never counts a cancelled one", () => {
    expect(isPurchaseComplete(order({ paymentMethod: "jazzcash", paymentStatus: "unpaid" }))).toBe(false);
    expect(isPurchaseComplete(order({ paymentMethod: "jazzcash", paymentStatus: "paid" }))).toBe(true);
    expect(isPurchaseComplete(order({ status: "cancelled" }))).toBe(false);
    start();
    trackPurchase(order({ paymentMethod: "easypaisa", paymentStatus: "unpaid" }));
    refresh();
    expect(gaEvents()).toEqual([]);
    expect(storage.size).toBe(0);
  });

  it("queues events sent before set-up, and drops them when no ID is set", () => {
    trackViewItem({ id: 1, name: "A", price: 100_000 });
    start("G-TEST1234", null);
    expect(gaEvents()).toEqual(["view_item"]);
    expect((globalThis as unknown as { window: { fbq?: unknown } }).window.fbq).toBeUndefined();

    resetAnalyticsForTests();
    fakeWindow();
    trackPurchase(order());
    start(null, null);
    expect(gaEvents()).toEqual([]);
    expect(storage.size).toBe(0);
  });

  it("tracks WhatsApp Contact and relays matching eventIDs to server-side CAPI", () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    const w = fakeWindow() as Record<string, unknown>;
    w.fetch = fetchMock;
    w.location = { href: "https://totbay.com/led/board", search: "", protocol: "https:", pathname: "/led/board" };

    start();
    trackViewItem({ id: 9, name: "LED Drawing Board", price: 149_900, category: "LED Boards" });
    trackBeginCheckout([{ id: 9, name: "LED Drawing Board", price: 149_900, quantity: 1 }], 149_900);
    trackWhatsAppContact({
      source: "sticky_bar",
      item: { id: 9, name: "LED Drawing Board", price: 149_900, quantity: 2 },
    });
    trackWhatsAppContact({ source: "floating_button" });
    refresh();

    expect(gaEvents()).toEqual(["view_item", "begin_checkout", "generate_lead", "generate_lead"]);
    expect(fbEvents()).toEqual(["PageView", "ViewContent", "InitiateCheckout", "Contact", "Contact"]);

    const fbContacts = fbCalls.filter((c) => c[0] === "track" && c[1] === "Contact");
    expect(fbContacts).toHaveLength(2);
    expect(fbContacts[0]![2]).toMatchObject({ content_name: "LED Drawing Board", content_category: "sticky_bar", value: 2998, currency: "PKR" });
    expect((fbContacts[0]![2] as Record<string, unknown>).source).toBeUndefined();
    const contactEventId = (fbContacts[0]![3] as { eventID: string }).eventID;
    expect(contactEventId).toMatch(/^wa_/);

    // Every browser event (initial PageView + funnel events) relays to /api/store/meta-capi with matching eventIds.
    expect(fetchMock).toHaveBeenCalledTimes(5);
    const capiPayloads = fetchMock.mock.calls.map((call) => {
      expect(call[0]).toBe("/api/store/meta-capi");
      expect((call[1] as RequestInit).keepalive).toBe(true);
      return JSON.parse(String((call[1] as RequestInit).body)) as Record<string, unknown>;
    });
    expect(capiPayloads.map((p) => p.eventName)).toEqual(["PageView", "ViewContent", "InitiateCheckout", "Contact", "Contact"]);
    const fbPageView = fbCalls.find((c) => c[0] === "track" && c[1] === "PageView")!;
    expect(capiPayloads[0]).toMatchObject({
      eventName: "PageView",
      eventId: (fbPageView[3] as { eventID: string }).eventID,
      eventSourceUrl: "https://totbay.com/led/board",
    });
    expect(capiPayloads[1]).toMatchObject({
      eventName: "ViewContent",
      contentCategory: "LED Boards",
    });
    expect(capiPayloads[3]).toMatchObject({
      eventName: "Contact",
      eventId: contactEventId,
      value: 2998,
      currency: "PKR",
      contentCategory: "sticky_bar",
      eventSourceUrl: "https://totbay.com/led/board",
    });
    expect(capiPayloads[4]).toMatchObject({
      eventName: "Contact",
      contentName: "WhatsApp Chat",
      contentCategory: "floating_button",
    });
  });

  it("persists fbclid into the _fbc cookie without changing its case", () => {
    const cookieJar: string[] = [];
    const doc = {
      get cookie() {
        return cookieJar.join("; ");
      },
      set cookie(val: string) {
        cookieJar.push(val);
      },
    };
    const w = fakeWindow() as Record<string, unknown>;
    w.location = { href: "https://totbay.com/?fbclid=IwAR0AbCdEf123_XYZ", search: "?fbclid=IwAR0AbCdEf123_XYZ", protocol: "https:", pathname: "/" };
    (globalThis as unknown as { document?: unknown }).document = doc;
    try {
      start();
      expect(cookieJar[0]).toMatch(/^_fbc=fb\.1\.\d+\.IwAR0AbCdEf123_XYZ; path=\/; max-age=7776000; SameSite=Lax; Secure$/);
    } finally {
      delete (globalThis as { document?: unknown }).document;
    }
  });

  it("builds the standard Meta Pixel <head> snippet only for valid numeric IDs", () => {
    const snippet = buildMetaPixelHeadScript(" 2016769503067160 ");
    expect(snippet).toContain("https://connect.facebook.net/en_US/fbevents.js");
    expect(snippet).toContain("n.disablePushState=!0");
    expect(snippet).toContain("fbq('init','2016769503067160')");
    expect(snippet).toContain("fbq('track','PageView',{},{eventID:__zwPvId})");
    expect(snippet).toContain("window.__zwMetaPixelId='2016769503067160'");
    expect(snippet).toContain("window.__zwMetaPageViewId=__zwPvId");
    expect(buildMetaPixelHeadScript(null)).toBeNull();
    expect(buildMetaPixelHeadScript("abc<script>")).toBeNull();
    expect(buildMetaPixelHeadScript("123")).toBeNull();
  });

  it("deduplicates SSR PageView to CAPI, tracks SPA PageViews, and recovers after leaving /admin", () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    const preQueue: Call[] = [
      ["init", "2016769503067160"],
      ["track", "PageView", {}, { eventID: "pv_ssr_123" }],
    ];
    const fbq = ((...args: unknown[]) => preQueue.push(args)) as unknown as {
      queue: Call[];
      loaded: boolean;
      version: string;
      disablePushState?: boolean;
    };
    fbq.queue = preQueue;
    fbq.loaded = true;
    fbq.version = "2.0";
    const w = fakeWindow() as Record<string, unknown>;
    w.fetch = fetchMock;
    w.location = { href: "https://totbay.com/", search: "", protocol: "https:", pathname: "/" };
    w.fbq = fbq;
    w.__zwMetaPixelId = "2016769503067160";
    w.__zwMetaPageViewId = "pv_ssr_123";

    startAnalytics({ ga4Id: null, metaPixelId: "2016769503067160" });
    // Calling startAnalytics again with the same config must not double-send PageView.
    startAnalytics({ ga4Id: null, metaPixelId: "2016769503067160" });
    trackViewItem({ id: 5, name: "LED Lamp", price: 150_000 });
    w.location = { href: "https://totbay.com/shop", search: "", protocol: "https:", pathname: "/shop" };
    trackPageView();
    refresh();

    expect(fbCalls.filter((c) => c[0] === "init")).toHaveLength(1);
    expect(fbEvents()).toEqual(["PageView", "ViewContent", "PageView"]);
    expect(fbq.disablePushState).toBe(true);
    const payloads = fetchMock.mock.calls.map((c) => JSON.parse(String((c[1] as RequestInit).body)) as Record<string, unknown>);
    expect(payloads.map((p) => p.eventName)).toEqual(["PageView", "ViewContent", "PageView"]);
    expect(payloads[0]).toMatchObject({ eventName: "PageView", eventId: "pv_ssr_123" });
    expect(payloads[2]).toMatchObject({ eventName: "PageView", eventSourceUrl: "https://totbay.com/shop" });

    // Leaving /admin back to storefront recovers cleanly instead of staying stuck off.
    disableAnalyticsForAdmin(null);
    w.fbq = undefined;
    w.location = { href: "https://totbay.com/shop", search: "", protocol: "https:", pathname: "/shop" };
    startAnalytics({ ga4Id: null, metaPixelId: "2016769503067160" });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("allows Cloudflare Web Analytics and Meta Pixel cloud collectors in production CSP", async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    try {
      const rules = await nextConfig.headers!();
      const csp = rules
        .flatMap((r) => r.headers)
        .find((h) => h.key === "Content-Security-Policy")?.value;
      expect(csp).toBeTruthy();

      const directives = new Map(
        csp!.split(";").map((part) => {
          const [name, ...values] = part.trim().split(/\s+/);
          return [name, values];
        }),
      );
      const scriptSrc = directives.get("script-src") ?? [];
      const connectSrc = directives.get("connect-src") ?? [];

      expect(scriptSrc).toContain("https://static.cloudflareinsights.com");
      expect(scriptSrc.some((v) => v.includes("a.run.app") || v.includes("on.aws"))).toBe(false);
      expect(connectSrc).toContain("https://cloudflareinsights.com");
      expect(connectSrc).toContain("https://*.a.run.app");
      expect(connectSrc).toContain("https://*.on.aws");
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
    }
  });
});

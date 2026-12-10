import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isPurchaseComplete, resetAnalyticsForTests, startAnalytics, trackAddToCart, trackPurchase, trackViewItem } from "@/client/analytics";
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
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { StoreApiError } from "@/client/orders-api";
import { cancelOrder, fetchOrderDetail } from "@/components/store/orders/orders-client";
import { ORDER_TOKEN_HEADER, placeOrderRequestSchema } from "@/shared/orders";

describe("components/store/orders/orders-client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("fetchOrderDetail sends credentials: include and omits X-Order-Token when token is null (signed-in cross-device)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ orderNumber: "10234", status: "pending_confirmation" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await fetchOrderDetail("10234", null);
    expect(res.orderNumber).toBe("10234");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/orders/10234");
    expect(init.method).toBe("GET");
    expect(init.credentials).toBe("include");
    expect(init.headers).toEqual({ Accept: "application/json" });
    expect((init.headers as Record<string, string>)[ORDER_TOKEN_HEADER]).toBeUndefined();
  });

  it("fetchOrderDetail and cancelOrder attach X-Order-Token when guest token is provided", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ orderNumber: "10235", status: "pending_confirmation" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ order: { orderNumber: "10235", status: "cancelled" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await fetchOrderDetail("10235", "guest_tok_1234567890");
    await cancelOrder("10235", "guest_tok_1234567890", "Changed mind");

    const [, getInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((getInit.headers as Record<string, string>)[ORDER_TOKEN_HEADER]).toBe("guest_tok_1234567890");

    const [cancelUrl, cancelInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(cancelUrl).toBe("/api/orders/10235/cancel");
    expect(cancelInit.method).toBe("POST");
    expect(cancelInit.credentials).toBe("include");
    expect((cancelInit.headers as Record<string, string>)[ORDER_TOKEN_HEADER]).toBe("guest_tok_1234567890");
    expect(cancelInit.body).toBe(JSON.stringify({ reason: "Changed mind" }));
  });

  it("maps API error JSON into StoreApiError and wraps network failures", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { code: "ORDER_NOT_CANCELLABLE", message: "Already shipped", fields: { order: "locked" } },
          }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(cancelOrder("10236", null)).rejects.toMatchObject({
      name: "StoreApiError",
      status: 409,
      code: "ORDER_NOT_CANCELLABLE",
      message: "Already shipped",
      fields: { order: "locked" },
    });

    await expect(fetchOrderDetail("10236", null)).rejects.toBeInstanceOf(StoreApiError);
  });
});

describe("placeOrderRequestSchema contract for saved-address, coupon, and online methods", () => {
  it("accepts signed-in saved addressId with JazzCash/Easypaisa and couponCode", () => {
    const parsed = placeOrderRequestSchema.safeParse({
      idempotencyKey: "1234567890abcdef",
      items: [{ variantId: 1, quantity: 2 }],
      addressId: 7,
      couponCode: "WINTER15",
      paymentMethod: "jazzcash",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.addressId).toBe(7);
      expect(parsed.data.paymentMethod).toBe("jazzcash");
      expect(parsed.data.couponCode).toBe("WINTER15");
    }
  });

  it("requires guest address fields when addressId is omitted", () => {
    const missing = placeOrderRequestSchema.safeParse({
      idempotencyKey: "1234567890abcdef",
      items: [{ variantId: 1, quantity: 1 }],
      addressId: null,
      paymentMethod: "easypaisa",
    });
    expect(missing.success).toBe(false);
    if (!missing.success) {
      const paths = missing.error.issues.map((i) => i.path[0]);
      expect(paths).toContain("customerName");
      expect(paths).toContain("phone");
      expect(paths).toContain("cityId");
      expect(paths).toContain("addressLine");
    }
  });
});

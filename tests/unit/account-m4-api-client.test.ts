import { afterEach, describe, expect, it, vi } from "vitest";
import { StoreApiError } from "@/client/orders-api";
import { accountApi } from "@/components/store/account/account-api";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("M4 Account API Client (`accountApi`)", () => {
  it("handles 204 No Content on deleteAddress without JSON parse errors", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(accountApi.deleteAddress(42)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/me/addresses/42",
      expect.objectContaining({ method: "DELETE", credentials: "same-origin" }),
    );
  });

  it("maps 409 PHONE_TAKEN and 422 field arrays to StoreApiError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: "PHONE_TAKEN",
              message: "An account with this mobile number already exists.",
              fields: { phoneNumber: ["An account with this mobile number already exists."] },
            },
          }),
          { status: 409 },
        ),
      ),
    );

    await expect(
      accountApi.updateProfile({ phoneNumber: "+923001234567" }),
    ).rejects.toMatchObject({
      name: "StoreApiError",
      status: 409,
      code: "PHONE_TAKEN",
      fields: { phoneNumber: "An account with this mobile number already exists." },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: "VALIDATION_ERROR",
              message: "Please check the highlighted fields.",
              fields: { currentPassword: ["Current password is incorrect."] },
            },
          }),
          { status: 422 },
        ),
      ),
    );

    try {
      await accountApi.changePassword({
        currentPassword: "wrong-password",
        newPassword: "new-password-10",
      });
      expect.unreachable("Expected StoreApiError");
    } catch (error) {
      expect(error).toBeInstanceOf(StoreApiError);
      expect((error as StoreApiError).status).toBe(422);
      expect((error as StoreApiError).fields.currentPassword).toBe(
        "Current password is incorrect.",
      );
    }
  });

  it("fetches session-authenticated order details and cancels orders without a guest token", async () => {
    const fetchMock = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ orderNumber: "10231" }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await accountApi.getOrderDetail("10231");
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/orders/10231");
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ credentials: "same-origin" });

    await accountApi.cancelOrder("10231", null);
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/orders/10231/cancel");
  });

  it("paginates GET /api/products?limit=24&page=N in fetchProductsByIds and stops early once all IDs are found", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [{ id: 10, name: "Product 10" }, { id: 11, name: "Product 11" }],
            total: 30,
            page: 1,
            limit: 24,
            hasMore: true,
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [{ id: 25, name: "Product 25" }],
            total: 30,
            page: 2,
            limit: 24,
            hasMore: true,
          }),
          { status: 200 },
        ),
      );

    vi.stubGlobal("fetch", fetchMock);

    const map = await accountApi.fetchProductsByIds([10, 25]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/products?limit=24&page=1");
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/products?limit=24&page=2");
    expect(map.get(10)?.name).toBe("Product 10");
    expect(map.get(25)?.name).toBe("Product 25");
    expect(map.size).toBe(2);
  });
});

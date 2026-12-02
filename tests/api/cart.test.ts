import { beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { seedAttributes } from "@/server/db/seed/attributes";
import { seedSettings } from "@/server/db/seed/settings";
import type { CartQuoteResult } from "@/shared/cart";
import { authed, createUser, signIn } from "../setup/auth";

// Phase 6: POST /api/cart/quote (FR-5.1 guest, FR-5.2, FR-5.4, NFR-15).

let admin: string;

beforeEach(async () => {
  const db = getDb();
  seedSettings(db);
  seedAttributes(db);
  await createUser("admin");
  admin = await signIn("admin@zainwear.test");
});

const adminCall = (method: string, path: string, body?: unknown) =>
  app.request(`/api/admin${path}`, authed(admin, { method, body: body === undefined ? undefined : JSON.stringify(body) }));

const quoteCall = (body: unknown) =>
  app.request("/api/cart/quote", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
    body: JSON.stringify(body),
  });

async function expectJson<T>(res: Response, status: number): Promise<T> {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  return JSON.parse(text) as T;
}

async function seedProduct(stock: number, extra: Record<string, unknown> = {}) {
  const cat = await expectJson<{ id: number }>(
    await adminCall("POST", "/categories", { name: `Cat ${Math.random().toString(36).slice(2, 7)}` }),
    201,
  );
  const product = await expectJson<{ id: number; variants: { id: number }[] }>(
    await adminCall("POST", "/products", {
      name: "Quote Tracksuit",
      categoryId: cat.id,
      price: 349_900,
      status: "published",
      variants: [{ sku: `QT-${Math.random().toString(36).slice(2, 7).toUpperCase()}`, stock }],
      ...extra,
    }),
    201,
  );
  return { productId: product.id, variantId: product.variants[0]!.id };
}

describe("POST /api/cart/quote", () => {
  it("returns server prices and ignores client totals", async () => {
    const { variantId } = await seedProduct(10);
    const q = await expectJson<CartQuoteResult>(
      await quoteCall({ items: [{ variantId, quantity: 2, price: 1, lineTotal: 2 }], total: 1 }),
      200,
    );
    expect(q.lines[0]).toMatchObject({ variantId, unitPrice: 349_900, quantity: 2, lineTotal: 699_800 });
    expect(q.subtotal).toBe(699_800);
    expect(q.grandTotal).toBe(699_800);
    expect(q.delivery).toMatchObject({ isFree: true, label: "Free" });
  });

  it("caps quantities at stock and lowers them when stock drops", async () => {
    const { variantId } = await seedProduct(4);
    const capped = await expectJson<CartQuoteResult>(await quoteCall({ items: [{ variantId, quantity: 9 }] }), 200);
    expect(capped.lines[0]).toMatchObject({ quantity: 4, atMaxStock: true, wasAdjusted: true });
    expect(capped.warnings[0]!.code).toBe("STOCK_LOWERED");

    await expectJson(await adminCall("PATCH", `/variants/${variantId}/stock`, { setTo: 1 }), 200);
    const dropped = await expectJson<CartQuoteResult>(await quoteCall({ items: [{ variantId, quantity: 4 }] }), 200);
    expect(dropped.lines[0]).toMatchObject({ quantity: 1, availableStock: 1 });
    expect(dropped.warnings[0]!.message).toContain("Only 1 left");
  });

  it("removes products deleted after they were added", async () => {
    const { productId, variantId } = await seedProduct(5);
    await adminCall("DELETE", `/products/${productId}`);
    const q = await expectJson<CartQuoteResult>(await quoteCall({ items: [{ variantId, quantity: 1 }] }), 200);
    expect(q.lines).toEqual([]);
    expect(q.removedVariantIds).toEqual([variantId]);
    expect(q.warnings[0]!.code).toBe("UNAVAILABLE");
  });

  it("validates the request body", async () => {
    const bad = await expectJson<{ error: { code: string } }>(
      await quoteCall({ items: [{ variantId: -1, quantity: 0 }] }),
      422,
    );
    expect(bad.error.code).toBe("VALIDATION_ERROR");
    const tooMany = await quoteCall({ items: Array.from({ length: 51 }, (_, i) => ({ variantId: i + 1, quantity: 1 })) });
    expect(tooMany.status).toBe(422);
    const empty = await expectJson<CartQuoteResult>(await quoteCall({ items: [] }), 200);
    expect(empty.itemCount).toBe(0);
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import type { DB } from "@/server/db/client";
import { activityLog, stockMovements } from "@/server/db/schema";
import { setSettings } from "@/server/services/settings";
import { createProduct, deleteProduct, getProduct, updateProduct } from "@/server/services/products";
import { adjustStock, changeStock, listLowStock, listStockMovements } from "@/server/services/stock";
import { createCategory } from "@/server/services/taxonomy";
import { productInputSchema, productUpdateSchema, stockAdjustSchema } from "@/shared/catalog";
import { makeActor, seedOptions } from "../setup/catalog";
import { createTestDb } from "../setup/db";

let db: DB;
let actor: ReturnType<typeof makeActor>;
let opt: ReturnType<typeof seedOptions>;
let categoryId: number;

beforeEach(() => {
  db = createTestDb();
  actor = makeActor(db);
  opt = seedOptions(db);
  categoryId = createCategory(db, actor, { name: "Men" }).id;
});

const err = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e as { status: number; code: string; fields?: Record<string, string[]> };
  }
  throw new Error("expected an error");
};

function product(stocks: number[], name = "Fleece Tracksuit") {
  const sizes = ["S", "M", "L", "XL", "XXL"];
  return createProduct(
    db,
    actor,
    productInputSchema.parse({
      name,
      categoryId,
      price: 499900,
      variants: stocks.map((stock, i) => ({ sku: `${name.slice(0, 2).toUpperCase()}-${sizes[i]}`, stock, optionValueIds: [opt.size[sizes[i]!]!] })),
    }),
  );
}
const adjust = (variantId: number, input: Record<string, unknown>) => adjustStock(db, actor, variantId, stockAdjustSchema.parse(input));

describe("adjustStock (FR-A2.2)", () => {
  it("adds stock, logs a movement with the new level, and updates the product total", () => {
    const p = product([4, 2]);
    const v = p.variants[0]!;
    expect(adjust(v.id, { delta: 6, note: "New delivery" })).toMatchObject({ stock: 10, delta: 6 });
    const [last] = listStockMovements(db, v.id);
    expect(last).toMatchObject({ delta: 6, stockAfter: 10, reason: "admin_adjust", note: "New delivery", actorUserId: actor.id, actorName: actor.name });
    expect(getProduct(db, p.id).totalStock).toBe(12);
    const log = db.select().from(activityLog).all().find((l) => l.action === "stock.adjust");
    expect(log?.meta).toMatchObject({ sku: v.sku, from: 4, to: 10, delta: 6 });
  });

  it("sets a counted stock level (logs the difference) and does nothing when unchanged", () => {
    const v = product([4]).variants[0]!;
    expect(adjust(v.id, { setTo: 1 })).toMatchObject({ stock: 1, delta: -3 });
    const before = db.select().from(stockMovements).all().length;
    expect(adjust(v.id, { setTo: 1 })).toMatchObject({ stock: 1, delta: 0 });
    expect(db.select().from(stockMovements).all()).toHaveLength(before);
  });

  it("never goes below zero and writes nothing when refused", () => {
    const v = product([3]).variants[0]!;
    const before = db.select().from(stockMovements).all().length;
    const e = err(() => adjust(v.id, { delta: -4 }));
    expect([e.status, e.code]).toEqual([422, "INSUFFICIENT_STOCK"]);
    expect(getProduct(db, v.productId).variants[0]!.stock).toBe(3);
    expect(db.select().from(stockMovements).all()).toHaveLength(before);
  });

  it("404s variants of deleted products", () => {
    const p = product([3]);
    deleteProduct(db, actor, p.id);
    expect(err(() => adjust(p.variants[0]!.id, { delta: 1 })).status).toBe(404);
  });

  it("validates the request: either delta or setTo, not zero", () => {
    expect(stockAdjustSchema.safeParse({ delta: 1, setTo: 2 }).success).toBe(false);
    expect(stockAdjustSchema.safeParse({}).success).toBe(false);
    expect(stockAdjustSchema.safeParse({ delta: 0 }).success).toBe(false);
    expect(stockAdjustSchema.safeParse({ setTo: -1 }).success).toBe(false);
  });
});

describe("changeStock (atomic decrement)", () => {
  it("takes stock only while enough is left: second of two orders for 3 of 5 is refused", () => {
    const v = product([5]).variants[0]!;
    db.transaction((tx) => changeStock(tx, { variantId: v.id, delta: -3, reason: "order_reserved", orderId: 1 }));
    const e = err(() => db.transaction((tx) => changeStock(tx, { variantId: v.id, delta: -3, reason: "order_reserved", orderId: 2 })));
    expect(e.code).toBe("INSUFFICIENT_STOCK");
    const moves = listStockMovements(db, v.id);
    expect(moves.map((m) => [m.reason, m.delta, m.stockAfter, m.orderId])).toEqual([
      ["order_reserved", -3, 2, 1],
      ["initial", 5, 5, null],
    ]);
  });

  it("404s an unknown variant", () => {
    expect(err(() => changeStock(db, { variantId: 999, delta: 1, reason: "admin_adjust" })).status).toBe(404);
  });
});

describe("listLowStock (FR-A2.4)", () => {
  it("lists active variants at or below the threshold, lowest first", () => {
    const p = product([0, 5, 6, 2]);
    product([1], "Deleted Hoodie");
    deleteProduct(db, actor, getProduct(db, p.id + 1).id);
    // Switch off the XL variant (stock 2): it no longer counts.
    updateProduct(
      db,
      actor,
      p.id,
      productUpdateSchema.parse({ variants: p.variants.slice(0, 3).map((v) => ({ id: v.id, sku: v.sku, optionValueIds: v.optionValueIds })) }),
    );
    let low = listLowStock(db);
    expect(low.threshold).toBe(5);
    expect(low.items.map((i) => [i.sku, i.stock])).toEqual([["FL-S", 0], ["FL-M", 5]]);
    // What the Low stock page searches and filters by.
    expect(low.items[0]).toMatchObject({ variantLabel: "S", categoryName: expect.any(String), thumbKey: null });
    setSettings(db, { "inventory.low_stock_threshold": 0 });
    low = listLowStock(db);
    expect(low.items.map((i) => i.sku)).toEqual(["FL-S"]);
  });
});

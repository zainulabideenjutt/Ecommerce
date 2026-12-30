import { and, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { StaffUser } from "@/server/auth/middleware";
import { setDb, type DB } from "@/server/db/client";
import { activityLog, cities, orders, orderStatusHistory, productVariants, stockMovements } from "@/server/db/schema";
import { seedCities } from "@/server/db/seed/cities";
import { seedSettings } from "@/server/db/seed/settings";
import { resetEnvCache } from "@/server/lib/env";
import {
  adminOrderDetail,
  cancelOrderAsStaff,
  changeOrderStatus,
  confirmOrder,
  editOrder,
  listAdminOrders,
  searchVariants,
} from "@/server/services/admin-orders";
import { addToBlacklist, listBlacklist, removeFromBlacklist } from "@/server/services/blacklist";
import { placeOrder } from "@/server/services/orders";
import { createProduct } from "@/server/services/products";
import { createCategory } from "@/server/services/taxonomy";
import { adminOrderListQuerySchema, editOrderSchema, type AdminOrderListQuery, type EditOrderInput } from "@/shared/admin-orders";
import { productInputSchema } from "@/shared/catalog";
import { ORDER_STATUSES, ORDER_TRANSITIONS, placeOrderRequestSchema, type OrderStatus } from "@/shared/orders";
import { makeActor } from "../setup/catalog";
import { createTestDb } from "../setup/db";

// Phase 8 admin order service (FR-A3.1, FR-A3.2, FR-A3.4, FR-C.1–C.3) and blacklist (FR-A4.2, D2).

beforeAll(() => {
  process.env.APP_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString("base64");
  resetEnvCache();
});

let db: DB;
let staff: StaffUser;
let admin: StaffUser;
let categoryId: number;
let lahore: number;
let seq = 0;

beforeEach(() => {
  db = createTestDb();
  setDb(db);
  seedSettings(db);
  seedCities(db);
  staff = { ...makeActor(db, "staff-1", "Sara Staff"), email: "staff-1@zainwear.test", role: "staff" } as StaffUser;
  admin = { ...makeActor(db, "admin-1", "Asad Admin"), email: "admin-1@zainwear.test", role: "admin" } as StaffUser;
  categoryId = createCategory(db, admin, { name: "Unit Admin Orders" }).id;
  lahore = db.select().from(cities).all().find((c) => c.name === "Lahore")!.id;
});

const err = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e as { status: number; code: string; message: string };
  }
  throw new Error("expected an error");
};

function product(stock: number, price = 499_900) {
  seq += 1;
  const p = createProduct(
    db,
    admin,
    productInputSchema.parse({ name: `Unit AO Tracksuit ${seq}`, categoryId, price, status: "published", variants: [{ sku: `UAO-${seq}`, stock }] }),
  );
  return { variantId: p.variants[0]!.id, name: p.name, sku: `UAO-${seq}` };
}
const stockOf = (variantId: number) => db.select({ s: productVariants.stock }).from(productVariants).where(eq(productVariants.id, variantId)).get()!.s;

function order(items: { variantId: number; quantity: number }[], phone = "03217654321", name = "Hamza Ali") {
  const r = placeOrder(
    db,
    placeOrderRequestSchema.parse({ idempotencyKey: crypto.randomUUID(), items, customerName: name, phone, cityId: lahore, area: "Johar Town", addressLine: "House 7, Street 9, Johar Town", paymentMethod: "cod" }),
  );
  return db.select().from(orders).where(eq(orders.orderNumber, r.orderNumber)).get()!;
}
const force = (id: number, status: OrderStatus) => db.update(orders).set({ status }).where(eq(orders.id, id)).run();
const list = (q: AdminOrderListQuery = {}) => listAdminOrders(db, adminOrderListQuerySchema.parse(q));
const editIt = (id: number, input: EditOrderInput, actor = staff) => editOrder(db, actor, id, editOrderSchema.parse(input));

describe("state machine (FR-A3.2)", () => {
  it("each admin action succeeds exactly when ORDER_TRANSITIONS allows it", () => {
    const { variantId } = product(500);
    const actions: Array<[OrderStatus, (id: number) => unknown]> = [
      ["confirmed", (id) => confirmOrder(db, staff, id, { via: "call" })],
      ["packed", (id) => changeOrderStatus(db, staff, id, { to: "packed" })],
      ["shipped", (id) => changeOrderStatus(db, staff, id, { to: "shipped" })],
      ["delivered", (id) => changeOrderStatus(db, staff, id, { to: "delivered" })],
      ["cancelled", (id) => cancelOrderAsStaff(db, staff, id, { reason: "Customer asked" })],
    ];
    for (const from of ORDER_STATUSES) {
      for (const [to, run] of actions) {
        const o = order([{ variantId, quantity: 1 }]);
        force(o.id, from);
        if (ORDER_TRANSITIONS[from].includes(to)) {
          run(o.id);
          expect(db.select().from(orders).where(eq(orders.id, o.id)).get()!.status, `${from}→${to}`).toBe(to);
        } else {
          const e = err(() => run(o.id));
          expect(e.status, `${from}→${to}`).toBe(409);
          expect(db.select().from(orders).where(eq(orders.id, o.id)).get()!.status).toBe(from);
        }
      }
    }
  });

  it("confirm records via + note in history with the staff name and logs activity", () => {
    const { variantId } = product(5);
    const o = order([{ variantId, quantity: 1 }]);
    const { order: d } = confirmOrder(db, staff, o.id, { via: "whatsapp", note: "OK on WA" }, { ipAddress: "10.1.1.1" });
    expect(d).toMatchObject({ status: "confirmed", confirmedVia: "whatsapp" });
    const h = db.select().from(orderStatusHistory).where(and(eq(orderStatusHistory.orderId, o.id), eq(orderStatusHistory.toStatus, "confirmed"))).get()!;
    expect(h).toMatchObject({ actorType: "staff", actorUserId: "staff-1", actorName: "Sara Staff", contactMethod: "whatsapp", note: "OK on WA" });
    const log = db.select().from(activityLog).where(eq(activityLog.action, "order.confirmed")).get()!;
    expect(log).toMatchObject({ userId: "staff-1", userName: "Sara Staff", entityId: o.orderNumber, ipAddress: "10.1.1.1" });
  });

  it("delivered COD becomes paid; cancel restores stock", () => {
    const { variantId } = product(5);
    const a = order([{ variantId, quantity: 2 }]);
    confirmOrder(db, staff, a.id, { via: "call" });
    changeOrderStatus(db, staff, a.id, { to: "shipped" });
    expect(changeOrderStatus(db, staff, a.id, { to: "delivered" }).order.paymentStatus).toBe("paid");
    const b = order([{ variantId, quantity: 2 }]);
    expect(stockOf(variantId)).toBe(1);
    cancelOrderAsStaff(db, staff, b.id, { reason: "Duplicate order" });
    expect(stockOf(variantId)).toBe(3);
  });
});

describe("editOrder (FR-A3.4)", () => {
  it("applies stock deltas for increase, decrease, removed and added lines", () => {
    const a = product(10);
    const b = product(10);
    const c = product(10, 299_900);
    const o = order([
      { variantId: a.variantId, quantity: 2 },
      { variantId: b.variantId, quantity: 3 },
    ]);
    const { order: d } = editIt(o.id, { items: [{ variantId: a.variantId, quantity: 4 }, { variantId: c.variantId, quantity: 1 }] });
    expect([stockOf(a.variantId), stockOf(b.variantId), stockOf(c.variantId)]).toEqual([6, 10, 9]);
    expect(d.items.map((i) => [i.variantId, i.quantity, i.unitPrice])).toEqual(
      expect.arrayContaining([
        [a.variantId, 4, 499_900],
        [c.variantId, 1, 299_900],
      ]),
    );
    expect(d.items).toHaveLength(2);
    expect(d.subtotal).toBe(4 * 499_900 + 299_900);
    expect(d.grandTotal).toBe(d.subtotal);
    const moves = db.select().from(stockMovements).where(and(eq(stockMovements.orderId, o.id), eq(stockMovements.reason, "order_edited"))).all();
    expect(Object.fromEntries(moves.map((m) => [m.variantId, m.delta]))).toEqual({ [a.variantId]: -2, [b.variantId]: 3, [c.variantId]: -1 });
    expect(db.select().from(activityLog).where(eq(activityLog.action, "order.edit")).all()).toHaveLength(1);
  });

  it("keeps the original unit price when the catalog price changed", () => {
    const a = product(10);
    const o = order([{ variantId: a.variantId, quantity: 1 }]);
    db.update(productVariants).set({ price: 899_900 }).where(eq(productVariants.id, a.variantId)).run();
    const { order: d } = editIt(o.id, { items: [{ variantId: a.variantId, quantity: 3 }] });
    expect(d.items[0]).toMatchObject({ unitPrice: 499_900, lineTotal: 1_499_700 });
  });

  it("rolls everything back on a stock shortfall (STOCK_CHANGED)", () => {
    const a = product(10);
    const b = product(1);
    const o = order([{ variantId: a.variantId, quantity: 1 }]);
    const e = err(() => editIt(o.id, { items: [{ variantId: a.variantId, quantity: 5 }, { variantId: b.variantId, quantity: 2 }], notes: "changed" }));
    expect(e).toMatchObject({ status: 409, code: "STOCK_CHANGED" });
    expect([stockOf(a.variantId), stockOf(b.variantId)]).toEqual([9, 1]);
    const row = db.select().from(orders).where(eq(orders.id, o.id)).get()!;
    expect(row.notes).toBeNull();
    expect(row.subtotal).toBe(499_900);
  });

  it("refuses after shipping (ORDER_NOT_EDITABLE)", () => {
    const a = product(10);
    const o = order([{ variantId: a.variantId, quantity: 1 }]);
    force(o.id, "shipped");
    expect(err(() => editIt(o.id, { notes: "late" }))).toMatchObject({ status: 409, code: "ORDER_NOT_EDITABLE" });
  });
});

describe("listAdminOrders + customer stats (FR-A3.1, FR-C.3)", () => {
  it("searches number, name and 03… phone; pending queue oldest first", () => {
    const { variantId } = product(50);
    const a = order([{ variantId, quantity: 1 }], "03001112223", "Ayesha Khan");
    const b = order([{ variantId, quantity: 1 }], "03214445556", "Usman Tariq");
    db.update(orders).set({ createdAt: 1_000 }).where(eq(orders.id, b.id)).run();
    expect(list({ q: a.orderNumber }).orders.map((o) => o.id)).toEqual([a.id]);
    expect(list({ q: "ayesha" }).orders.map((o) => o.id)).toEqual([a.id]);
    expect(list({ q: "03214445556" }).orders.map((o) => o.id)).toEqual([b.id]);
    expect(list({ queue: "pending" }).orders.map((o) => o.id)).toEqual([b.id, a.id]);
    expect(list().orders.map((o) => o.id)).toEqual([a.id, b.id]);
    expect(list().pendingCount).toBe(2);
  });

  it("counts past, delivered, cancelled and returned orders for the phone", () => {
    const { variantId } = product(50);
    for (const s of ["delivered", "cancelled", "returned", "returned"] as const) force(order([{ variantId, quantity: 1 }]).id, s);
    const o = order([{ variantId, quantity: 1 }]);
    expect(adminOrderDetail(db, o.id).customer).toMatchObject({ pastOrders: 4, delivered: 1, cancelled: 1, returned: 2 });
  });
});

describe("searchVariants", () => {
  it("finds by SKU with price and stock", () => {
    const a = product(7, 159_900);
    expect(searchVariants(db, a.sku).variants).toEqual([expect.objectContaining({ variantId: a.variantId, sku: a.sku, price: 159_900, stock: 7 })]);
  });
});

describe("blacklist service (FR-A4.2, D2)", () => {
  it("adds normalized, rejects duplicates, lists with counts, removes in any format", () => {
    const { variantId } = product(10);
    force(order([{ variantId, quantity: 1 }], "03001234567").id, "returned");
    order([{ variantId, quantity: 1 }], "03001234567");
    const entry = addToBlacklist(db, staff, { phone: "+923001234567", reason: "Refused parcels" });
    expect(entry).toMatchObject({ phone: "+923001234567", createdByName: "Sara Staff", refusedOrders: 1, totalOrders: 2 });
    expect(err(() => addToBlacklist(db, admin, { phone: "+923001234567", reason: "Again" }))).toMatchObject({ status: 409, code: "ALREADY_BLACKLISTED" });
    expect(listBlacklist(db).entries).toHaveLength(1);
    expect(listBlacklist(db, "0300123").entries).toHaveLength(1);
    removeFromBlacklist(db, admin, "0300 1234567");
    expect(listBlacklist(db).entries).toHaveLength(0);
    expect(err(() => removeFromBlacklist(db, admin, "03001234567"))).toMatchObject({ status: 404 });
  });
});

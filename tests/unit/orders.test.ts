import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setDb, type DB } from "@/server/db/client";
import { activityLog, cities, orders, orderStatusHistory, phoneBlacklist, productVariants, stockMovements } from "@/server/db/schema";
import { seedCities } from "@/server/db/seed/cities";
import { seedSettings } from "@/server/db/seed/settings";
import { resetEnvCache } from "@/server/lib/env";
import {
  cancelOrderAsGuest,
  checkoutQuote,
  getOrderForGuest,
  lookupOrder,
  orderToken,
  placeOrder,
  transition,
} from "@/server/services/orders";
import { createProduct } from "@/server/services/products";
import { setSettings } from "@/server/services/settings";
import { createCategory } from "@/server/services/taxonomy";
import { productInputSchema } from "@/shared/catalog";
import { ORDER_STATUSES, ORDER_TRANSITIONS, placeOrderRequestSchema, type OrderStatus, type PlaceOrderRequestInput } from "@/shared/orders";
import { makeActor } from "../setup/catalog";
import { createTestDb } from "../setup/db";

// Phase 7 order service: placeOrder (FR-5.5, FR-6, D2), state machine transition() (FR-A3.2),
// guest token / lookup / cancel (FR-6.3, FR-8.3, FR-8.4).

beforeAll(() => {
  process.env.APP_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString("base64");
  resetEnvCache();
});

let db: DB;
let actor: ReturnType<typeof makeActor>;
let categoryId: number;
let lahore: number;
let seq = 0;

beforeEach(() => {
  db = createTestDb();
  setDb(db);
  seedSettings(db);
  seedCities(db);
  actor = makeActor(db);
  categoryId = createCategory(db, actor, { name: "Orders" }).id;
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

function product(stock: number, extra: Record<string, unknown> = {}) {
  seq += 1;
  const p = createProduct(
    db,
    actor,
    productInputSchema.parse({ name: `Unit Tracksuit ${seq}`, categoryId, price: 499_900, status: "published", variants: [{ sku: `UT-${seq}`, stock }], ...extra }),
  );
  return { variantId: p.variants[0]!.id, name: p.name };
}
const stockOf = (variantId: number) => db.select({ s: productVariants.stock }).from(productVariants).where(eq(productVariants.id, variantId)).get()!.s;

const request = (variantId: number, extra: Partial<PlaceOrderRequestInput> = {}) =>
  placeOrderRequestSchema.parse({
    idempotencyKey: crypto.randomUUID(),
    items: [{ variantId, quantity: 1 }],
    customerName: "Hamza Ali",
    phone: "0321 7654321",
    cityId: lahore,
    area: "Johar Town",
    addressLine: "House 7, Street 9, Johar Town",
    paymentMethod: "cod",
    ...extra,
  });
const orderRow = (number: string) => db.select().from(orders).where(eq(orders.orderNumber, number)).get()!;

describe("placeOrder", () => {
  it("strips client prices at the schema and prices from the catalog (FR-5.5)", () => {
    const { variantId } = product(5);
    const parsed = placeOrderRequestSchema.parse({ ...request(variantId), items: [{ variantId, quantity: 1, unitPrice: 1 }], grandTotal: 1 });
    expect(parsed).not.toHaveProperty("grandTotal");
    expect(parsed.items[0]).not.toHaveProperty("unitPrice");
    const r = placeOrder(db, parsed);
    expect(r.grandTotal).toBe(499_900);
    expect(orderRow(r.orderNumber).phone).toBe("+923217654321");
  });

  it("reserves stock atomically with an order_reserved movement", () => {
    const { variantId } = product(3);
    const r = placeOrder(db, request(variantId, { items: [{ variantId, quantity: 3 }] }));
    expect(stockOf(variantId)).toBe(0);
    const id = orderRow(r.orderNumber).id;
    expect(db.select().from(stockMovements).all().filter((m) => m.reason === "order_reserved")).toEqual([
      expect.objectContaining({ variantId, delta: -3, stockAfter: 0, orderId: id }),
    ]);
  });

  it("the second buyer of the last item gets STOCK_CHANGED and nothing is written", () => {
    const { variantId, name } = product(1);
    placeOrder(db, request(variantId));
    const e = err(() => placeOrder(db, request(variantId, { phone: "03001111111" })));
    expect([e.status, e.code]).toEqual([409, "STOCK_CHANGED"]);
    expect(e.message).toContain(name);
    expect(db.select().from(orders).all()).toHaveLength(1);
    expect(stockOf(variantId)).toBe(0);
  });

  it("is idempotent: same key → same order and token", () => {
    const { variantId } = product(5);
    const input = request(variantId);
    const a = placeOrder(db, input);
    const b = placeOrder(db, input);
    expect(b).toEqual(a);
    expect(db.select().from(orders).all()).toHaveLength(1);
    expect(stockOf(variantId)).toBe(4);
  });

  it("applies COD rules (D2) and refuses online methods", () => {
    const { variantId } = product(10);
    const codCode = (input: ReturnType<typeof request>) => {
      const e = err(() => placeOrder(db, input));
      expect(e.code).toBe("PAYMENT_METHOD_UNAVAILABLE");
      return e.message;
    };
    setSettings(db, { "cod.max_order_value": 400_000 });
    expect(codCode(request(variantId))).toContain("4,000");
    setSettings(db, { "cod.max_order_value": null });

    db.update(cities).set({ codEnabled: false }).where(eq(cities.id, lahore)).run();
    expect(codCode(request(variantId))).toContain("Lahore");
    db.update(cities).set({ codEnabled: true }).where(eq(cities.id, lahore)).run();

    const noCod = product(5, { codDisabled: true });
    codCode(request(noCod.variantId));

    db.insert(phoneBlacklist).values({ phone: "+923217654321", createdAt: Date.now() }).run();
    codCode(request(variantId));
    db.delete(phoneBlacklist).run();

    codCode(request(variantId, { paymentMethod: "jazzcash" }));
    codCode(request(variantId, { paymentMethod: "easypaisa" }));
    expect(stockOf(variantId)).toBe(10);
    expect(placeOrder(db, request(variantId)).status).toBe("pending_confirmation");
  });

  it("checkoutQuote reports the first COD block reason", () => {
    const { variantId } = product(5);
    const cod = () => checkoutQuote(db, { items: [{ variantId, quantity: 1 }], cityId: lahore, phone: "03217654321" }).paymentOptions[0]!;
    expect(cod()).toMatchObject({ method: "cod", available: true, reasonCode: null });
    db.insert(phoneBlacklist).values({ phone: "+923217654321", createdAt: Date.now() }).run();
    expect(cod().reasonCode).toBe("COD_PHONE_BLOCKED");
    setSettings(db, { "payments.cod.enabled": false });
    expect(cod().reasonCode).toBe("COD_DISABLED");
  });
});

describe("guest token, lookup and cancel", () => {
  it("token is deterministic per order + key and only its hash is stored", () => {
    const { variantId } = product(5);
    const input = request(variantId);
    const r = placeOrder(db, input);
    expect(r.token).toBe(orderToken(r.orderNumber, input.idempotencyKey));
    expect(orderToken(r.orderNumber, crypto.randomUUID())).not.toBe(r.token);
    expect(orderRow(r.orderNumber).guestTokenHash).not.toContain(r.token);
    expect(getOrderForGuest(db, r.orderNumber, r.token).orderNumber).toBe(r.orderNumber);
    for (const bad of [null, "", "nope", orderToken("99999", input.idempotencyKey)]) {
      expect(err(() => getOrderForGuest(db, r.orderNumber, bad)).code).toBe("ORDER_NOT_FOUND");
    }
  });

  it("lookupOrder matches number + normalized phone only", () => {
    const { variantId } = product(5);
    const r = placeOrder(db, request(variantId));
    expect(lookupOrder(db, r.orderNumber, "+923217654321")).toEqual({ orderNumber: r.orderNumber, token: r.token });
    expect(err(() => lookupOrder(db, r.orderNumber, "+923000000000")).code).toBe("ORDER_NOT_FOUND");
    expect(err(() => lookupOrder(db, "10999", "+923217654321")).code).toBe("ORDER_NOT_FOUND");
  });

  it("cancelOrderAsGuest restores stock before shipping and refuses after", () => {
    const { variantId } = product(5);
    const a = placeOrder(db, request(variantId, { items: [{ variantId, quantity: 2 }] }));
    const res = cancelOrderAsGuest(db, a.orderNumber, a.token, "Changed my mind");
    expect(res.order).toMatchObject({ status: "cancelled", cancelReason: "Changed my mind", canCancel: false });
    expect(stockOf(variantId)).toBe(5);

    const b = placeOrder(db, request(variantId, { items: [{ variantId, quantity: 2 }] }));
    const id = orderRow(b.orderNumber).id;
    transition(db, { orderId: id, to: "confirmed", actor: { type: "staff", userId: actor.id, name: actor.name }, contactMethod: "call" });
    transition(db, { orderId: id, to: "shipped", actor: { type: "staff", userId: actor.id, name: actor.name } });
    const e = err(() => cancelOrderAsGuest(db, b.orderNumber, b.token));
    expect([e.status, e.code]).toEqual([409, "ORDER_NOT_CANCELLABLE"]);
    expect(stockOf(variantId)).toBe(3);
  });
});

describe("transition() state machine (FR-A3.2)", () => {
  const staff = () => ({ type: "staff" as const, userId: actor.id, name: actor.name });

  // Walks a fresh order along the shortest allowed path to `status`.
  const paths: Record<OrderStatus, OrderStatus[]> = {
    pending_confirmation: [],
    confirmed: ["confirmed"],
    packed: ["confirmed", "packed"],
    shipped: ["confirmed", "shipped"],
    delivered: ["confirmed", "shipped", "delivered"],
    returned: ["confirmed", "shipped", "returned"],
    refunded: ["confirmed", "shipped", "returned", "refunded"],
    cancelled: ["cancelled"],
  };
  function orderAt(status: OrderStatus) {
    const { variantId } = product(5);
    const r = placeOrder(db, request(variantId));
    const id = orderRow(r.orderNumber).id;
    for (const to of paths[status]) transition(db, { orderId: id, to, actor: staff() });
    return { id, variantId };
  }

  it("allows exactly the transitions in ORDER_TRANSITIONS", () => {
    for (const from of ORDER_STATUSES) {
      for (const to of ORDER_STATUSES) {
        const { id } = orderAt(from);
        const allowed = ORDER_TRANSITIONS[from].includes(to);
        if (allowed) {
          expect(transition(db, { orderId: id, to, actor: staff() }).status, `${from} → ${to}`).toBe(to);
        } else {
          const e = err(() => transition(db, { orderId: id, to, actor: staff() }));
          expect([e.status, e.code], `${from} → ${to}`).toEqual([409, "INVALID_TRANSITION"]);
          expect(db.select().from(orders).where(eq(orders.id, id)).get()!.status).toBe(from);
        }
      }
    }
  });

  it("writes history, logs staff actions and sets timestamps", () => {
    const { id } = orderAt("pending_confirmation");
    transition(db, { orderId: id, to: "confirmed", actor: staff(), contactMethod: "whatsapp", note: "Confirmed on WhatsApp", now: 1_000 });
    const row = db.select().from(orders).where(eq(orders.id, id)).get()!;
    expect(row).toMatchObject({ status: "confirmed", confirmedAt: 1_000, confirmedVia: "whatsapp" });
    const history = db.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, id)).all().sort((a, b) => a.id - b.id);
    expect(history.map((h) => [h.fromStatus, h.toStatus, h.actorType])).toEqual([
      [null, "pending_confirmation", "guest"],
      ["pending_confirmation", "confirmed", "staff"],
    ]);
    expect(history[1]).toMatchObject({ note: "Confirmed on WhatsApp", contactMethod: "whatsapp", actorUserId: actor.id });
    expect(db.select().from(activityLog).all().find((l) => l.action === "order.confirmed")).toMatchObject({ entityType: "order", entityId: row.orderNumber });
  });

  it("delivered COD becomes paid; guest actions are not in the activity log", () => {
    const { id } = orderAt("shipped");
    expect(transition(db, { orderId: id, to: "delivered", actor: staff() }).paymentStatus).toBe("paid");
    const other = orderAt("pending_confirmation");
    const before = db.select().from(activityLog).all().length;
    transition(db, { orderId: other.id, to: "cancelled", actor: { type: "guest" } });
    expect(db.select().from(activityLog).all().length).toBe(before);
  });

  it("cancel restores stock exactly once, also from packed", () => {
    const { id, variantId } = orderAt("packed");
    expect(stockOf(variantId)).toBe(4);
    transition(db, { orderId: id, to: "cancelled", actor: staff(), note: "Customer unreachable" });
    expect(stockOf(variantId)).toBe(5);
    expect(err(() => transition(db, { orderId: id, to: "cancelled", actor: staff() })).code).toBe("INVALID_TRANSITION");
    expect(stockOf(variantId)).toBe(5);
    expect(db.select().from(orders).where(eq(orders.id, id)).get()).toMatchObject({ cancelReason: "Customer unreachable" });
  });
});

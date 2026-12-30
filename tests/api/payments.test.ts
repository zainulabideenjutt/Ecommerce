import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { cities, couponRedemptions, coupons, jobs, orders, payments, productVariants } from "@/server/db/schema";
import { seedCities } from "@/server/db/seed/cities";
import { seedSettings } from "@/server/db/seed/settings";
import { setGatewayFactory } from "@/server/payments";
import { EasypaisaGateway } from "@/server/payments/easypaisa";
import { jazzCashHash } from "@/server/payments/jazzcash";
import { setQueue } from "@/server/queue";
import { jobHandlers } from "@/server/queue/handlers";
import { SqliteQueue } from "@/server/queue/sqlite-queue";
import { expireUnpaidOrders } from "@/server/services/payments";
import { createProduct } from "@/server/services/products";
import { setSettings } from "@/server/services/settings";
import { createCategory } from "@/server/services/taxonomy";
import { productInputSchema } from "@/shared/catalog";
import { ORDER_TOKEN_HEADER, type PlaceOrderResult } from "@/shared/orders";
import type { PaymentPageState, PayOrderResult } from "@/shared/payments";
import { authed, createUser, ORIGIN, signIn } from "../setup/auth";
import { makeActor } from "../setup/catalog";

// Phase 14: JazzCash and Easypaisa (FR-P.1–P.4, FR-A6.4, NFR-8, D1, D8).

const HOUR = 3_600_000;
const SALT = "salt-xyz";
let lahore: number;
let variantId: number;
let adminCookie: string;
let clock: number;
let ip = 0;

beforeEach(async () => {
  const db = getDb();
  seedSettings(db);
  seedCities(db);
  setGatewayFactory(undefined);
  lahore = db.select().from(cities).all().find((c) => c.name === "Lahore")!.id;
  const categoryId = createCategory(db, makeActor(db), { name: "Pay" }).id;
  const product = createProduct(
    db,
    makeActor(db),
    productInputSchema.parse({ name: "Pay Tracksuit", categoryId, price: 449_900, status: "published", variants: [{ sku: "PAY-1", stock: 10 }] }),
  );
  variantId = product.variants[0]!.id;
  clock = Date.now();
  setQueue(new SqliteQueue(db, { now: () => clock }));
  await createUser("admin");
  adminCookie = await signIn("admin@zainwear.test");
});

async function json<T>(res: Response, status: number): Promise<T> {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  return JSON.parse(text) as T;
}

const savePayments = (body: unknown) =>
  app.request("/api/admin/settings/payments", authed(adminCookie, { method: "PATCH", body: JSON.stringify(body) }));

async function enableJazzCash() {
  await json(await savePayments({ jazzcash: { enabled: true, sandbox: true, merchantId: "MC12345", password: "pass-1", integritySalt: SALT } }), 200);
}

async function place(method: "jazzcash" | "easypaisa" | "cod", extra: Record<string, unknown> = {}) {
  ip += 1;
  const res = await app.request("/api/checkout/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, "x-forwarded-for": `10.21.0.${ip}` },
    body: JSON.stringify({
      idempotencyKey: crypto.randomUUID(),
      items: [{ variantId, quantity: 2 }],
      customerName: "Ayesha Khan",
      phone: "03001234567",
      email: "ayesha@example.com",
      cityId: lahore,
      area: "Model Town",
      addressLine: "House 12, Street 4, Model Town",
      paymentMethod: method,
      ...extra,
    }),
  });
  const placed = await json<PlaceOrderResult>(res, 201);
  const row = getDb().select().from(orders).where(eq(orders.orderNumber, placed.orderNumber)).get()!;
  return { ...placed, id: row.id, grandTotal: row.grandTotal };
}

const asGuest = (token: string, init: RequestInit = {}): RequestInit => ({
  ...init,
  headers: { "Content-Type": "application/json", Origin: ORIGIN, [ORDER_TOKEN_HEADER]: token, "x-forwarded-for": "10.22.0.1", ...init.headers },
});
const payPage = async (o: { orderNumber: string; token: string }) =>
  json<{ payment: PaymentPageState; order: { paymentStatus: string; paymentMethod: string; status: string } }>(
    await app.request(`/api/checkout/orders/${o.orderNumber}/pay`, asGuest(o.token)),
    200,
  );
const pay = (o: { orderNumber: string; token: string }, method: string) =>
  app.request(`/api/checkout/orders/${o.orderNumber}/pay`, asGuest(o.token, { method: "POST", body: JSON.stringify({ method }) }));

/** JazzCash's signed server-to-server notification for a reference. */
function jazzNotice(ref: string, code: string, amount: number, salt = SALT) {
  const fields: Record<string, string> = {
    pp_Amount: String(amount),
    pp_MerchantID: "MC12345",
    pp_ResponseCode: code,
    pp_ResponseMessage: code === "000" ? "Success" : "Declined by issuer",
    pp_TxnRefNo: ref,
    pp_Version: "1.1",
  };
  return new URLSearchParams({ ...fields, pp_SecureHash: jazzCashHash(fields, salt) }).toString();
}
// Gateways post from their own domain: a foreign Origin must not be blocked by csrf().
const fromGateway = (body: string, path: string) =>
  app.request(path, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: "https://sandbox.jazzcash.com.pk" }, body });

async function startJazzCash(o: { orderNumber: string; token: string }) {
  const res = await json<PayOrderResult>(await pay(o, "jazzcash"), 200);
  if (res.kind !== "redirect") throw new Error("expected a gateway form");
  return res.form.fields.pp_TxnRefNo!;
}

const stock = () => getDb().select().from(productVariants).where(eq(productVariants.id, variantId)).get()!.stock;
const order = (id: number) => getDb().select().from(orders).where(eq(orders.id, id)).get()!;

describe("settings (FR-A6.4)", () => {
  it("refuses to switch a gateway on until all of its credentials are saved; checkout hides it till then", async () => {
    const res = await json<{ error: { fields: Record<string, string[]> } }>(await savePayments({ jazzcash: { enabled: true, sandbox: true, merchantId: "MC1" } }), 422);
    expect(res.error.fields["jazzcash.enabled"]?.[0]).toContain("JazzCash");
    // Enabled flag set directly (e.g. old data) without keys: still hidden and refused at checkout.
    setSettings(getDb(), { "payments.jazzcash.enabled": true });
    const config = await json<{ paymentMethods: string[] }>(await app.request("/api/store/config"), 200);
    expect(config.paymentMethods).not.toContain("jazzcash");
    const refused = await app.request("/api/checkout/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN },
      body: JSON.stringify({ idempotencyKey: crypto.randomUUID(), items: [{ variantId, quantity: 1 }], customerName: "A K", phone: "03001234567", cityId: lahore, area: "Model Town", addressLine: "House 1, Street 2, Lahore", paymentMethod: "jazzcash" }),
    });
    expect(refused.status).toBe(422);

    await enableJazzCash();
    const after = await json<{ paymentMethods: string[] }>(await app.request("/api/store/config"), 200);
    expect(after.paymentMethods).toContain("jazzcash");

    await json(await savePayments({ easypaisa: { enabled: true, sandbox: true, storeId: "4321", hashKey: "0123456789ABCDEF" } }), 422);
    const ok = await json<{ easypaisa: { accountNumSet: boolean; accountNumMasked: string } }>(
      await savePayments({ easypaisa: { enabled: true, sandbox: true, storeId: "4321", hashKey: "0123456789ABCDEF", accountNum: "654321", username: "u", password: "p" } }),
      200,
    );
    expect(ok.easypaisa).toMatchObject({ accountNumSet: true, accountNumMasked: "****4321" });
  });
});

describe("JazzCash payment (FR-P.1–P.3)", () => {
  beforeEach(enableJazzCash);

  it("places an unpaid order, reserves stock, queues the 60-minute expiry and offers pay / switch to COD", async () => {
    const o = await place("jazzcash");
    expect(o.redirectUrl).toBe(`/checkout/pay/${o.orderNumber}`);
    expect(stock()).toBe(8);
    const job = getDb().select().from(jobs).where(eq(jobs.type, "orders.expire_unpaid")).get()!;
    expect(job.runAt).toBeGreaterThanOrEqual(clock + HOUR - 1000);

    const page = await payPage(o);
    expect(page.order.paymentStatus).toBe("unpaid");
    expect(page.payment).toMatchObject({ canPay: true, lastAttempt: "none" });
    expect(page.payment.choices.map((c) => [c.method, c.available])).toEqual([
      ["jazzcash", true],
      ["easypaisa", false],
      ["cod", true],
    ]);
    // Someone else's order: no token, no page.
    expect((await app.request(`/api/checkout/orders/${o.orderNumber}/pay`)).status).toBe(404);
  });

  it("marks Paid only after a verified callback; forged and duplicate callbacks change nothing", async () => {
    const o = await place("jazzcash");
    const ref = await startJazzCash(o);

    // Forged: wrong salt, or a tampered amount under a valid-looking hash.
    expect((await fromGateway(jazzNotice(ref, "000", o.grandTotal, "wrong-salt"), "/api/payments/jazzcash/callback")).status).toBe(400);
    const tampered = jazzNotice(ref, "000", o.grandTotal).replace(`pp_Amount=${o.grandTotal}`, "pp_Amount=100");
    expect((await fromGateway(tampered, "/api/payments/jazzcash/callback")).status).toBe(400);
    expect(order(o.id).paymentStatus).toBe("unpaid");

    const ok = await fromGateway(jazzNotice(ref, "000", o.grandTotal), "/api/payments/jazzcash/callback");
    expect(await json<{ result: string }>(ok, 200)).toMatchObject({ result: "paid" });
    expect(order(o.id).paymentStatus).toBe("paid");
    const paidRow = getDb().select().from(payments).where(eq(payments.gatewayRef, ref)).get()!;
    expect(paidRow).toMatchObject({ status: "paid", amount: o.grandTotal });
    expect(paidRow.verifiedAt).not.toBeNull();

    // Duplicate success, then a late "failed" for the same reference: still paid, nothing rewritten.
    await json(await fromGateway(jazzNotice(ref, "000", o.grandTotal), "/api/payments/jazzcash/callback"), 200);
    await json(await fromGateway(jazzNotice(ref, "199", o.grandTotal), "/api/payments/jazzcash/callback"), 200);
    expect(order(o.id).paymentStatus).toBe("paid");
    expect(getDb().select().from(payments).where(eq(payments.gatewayRef, ref)).get()!.verifiedAt).toBe(paidRow.verifiedAt);
    expect((await payPage(o)).payment).toMatchObject({ canPay: false, lastAttempt: "paid", expiresAt: null });
    expect((await pay(o, "jazzcash")).status).toBe(409);
    // Unknown reference.
    expect((await fromGateway(jazzNotice("T999", "000", 1), "/api/payments/jazzcash/callback")).status).toBe(404);
  });

  it("does not mark Paid when the charged amount differs from the order total", async () => {
    const o = await place("jazzcash");
    const ref = await startJazzCash(o);
    await json(await fromGateway(jazzNotice(ref, "000", o.grandTotal - 100), "/api/payments/jazzcash/callback"), 200);
    expect(order(o.id).paymentStatus).toBe("failed");
  });

  it("browser return: verifies, records and redirects to the pay page; a forged return redirects without changes", async () => {
    const o = await place("jazzcash");
    const ref = await startJazzCash(o);
    const forged = await fromGateway(jazzNotice(ref, "000", o.grandTotal, "nope"), "/api/payments/jazzcash/return");
    expect(forged.status).toBe(303);
    expect(forged.headers.get("location")).toBe(`/checkout/pay/${o.orderNumber}?result=error`);
    expect(order(o.id).paymentStatus).toBe("unpaid");

    const back = await fromGateway(jazzNotice(ref, "000", o.grandTotal), "/api/payments/jazzcash/return");
    expect(back.headers.get("location")).toBe(`/checkout/pay/${o.orderNumber}?result=paid`);
    expect(order(o.id).paymentStatus).toBe("paid");
  });

  it("after a failed payment the customer can retry (new reference) or switch to Cash on Delivery", async () => {
    const o = await place("jazzcash");
    const ref1 = await startJazzCash(o);
    const back = await fromGateway(jazzNotice(ref1, "199", o.grandTotal), "/api/payments/jazzcash/return");
    expect(back.headers.get("location")).toBe(`/checkout/pay/${o.orderNumber}?result=failed`);
    const page = await payPage(o);
    expect(page.order.paymentStatus).toBe("failed");
    expect(page.payment).toMatchObject({ canPay: true, lastAttempt: "failed", lastAttemptMessage: "Declined by issuer" });

    const ref2 = await startJazzCash(o);
    expect(ref2).not.toBe(ref1);
    expect(ref2.length).toBeLessThanOrEqual(20);

    expect(await json<PayOrderResult>(await pay(o, "cod"), 200)).toEqual({ kind: "cod" });
    expect(order(o.id)).toMatchObject({ paymentMethod: "cod", paymentStatus: "unpaid", status: "pending_confirmation" });
    expect((await payPage(o)).payment.canPay).toBe(false);
    // A COD order is not cancelled by the online-payment expiry.
    clock += 2 * HOUR;
    expect(expireUnpaidOrders(getDb(), clock)).toBe(0);
    expect(order(o.id).status).toBe("pending_confirmation");
  });

  it("switch to COD respects COD rules (limit, blacklist)", async () => {
    setSettings(getDb(), { "cod.max_order_value": 100_000 });
    const o = await place("jazzcash");
    const page = await payPage(o);
    expect(page.payment.choices.find((c) => c.method === "cod")).toMatchObject({ available: false });
    expect(page.payment.choices.find((c) => c.method === "cod")!.reason).toContain("Rs.");
    expect((await pay(o, "cod")).status).toBe(422);
    expect(order(o.id).paymentMethod).toBe("jazzcash");
  });
});

describe("unpaid expiry (D1)", () => {
  beforeEach(enableJazzCash);

  it("the queued job cancels orders still unpaid after 60 minutes, restoring stock and the coupon use", async () => {
    getDb().insert(coupons).values({ code: "SAVE10", type: "percent", value: 1000, isActive: true, createdAt: clock, updatedAt: clock }).run();
    const unpaid = await place("jazzcash", { couponCode: "SAVE10" });
    const paid = await place("jazzcash");
    await fromGateway(jazzNotice(await startJazzCash(paid), "000", paid.grandTotal), "/api/payments/jazzcash/callback");
    expect(stock()).toBe(6);
    expect(getDb().select().from(coupons).get()!.usedCount).toBe(1);

    // Not yet due: the job leaves everything alone.
    clock += HOUR - 60_000;
    expect(expireUnpaidOrders(getDb(), clock)).toBe(0);

    clock += 2 * 60_000;
    const run = await new SqliteQueue(getDb(), { now: () => clock }).process(jobHandlers, { limit: 10 });
    expect(run.failed).toBe(0);
    expect(order(unpaid.id)).toMatchObject({ status: "cancelled", cancelReason: "Payment not received within 60 minutes" });
    expect(order(paid.id)).toMatchObject({ status: "pending_confirmation", paymentStatus: "paid" });
    expect(stock()).toBe(8);
    expect(getDb().select().from(coupons).get()!.usedCount).toBe(0);
    expect(getDb().select().from(couponRedemptions).where(eq(couponRedemptions.orderId, unpaid.id)).all()).toHaveLength(0);
    expect((await payPage(unpaid)).payment).toMatchObject({ canPay: false, choices: [] });
    expect((await pay(unpaid, "jazzcash")).status).toBe(409);

    // Running again is harmless.
    expect(expireUnpaidOrders(getDb(), clock)).toBe(0);
    expect(stock()).toBe(8);
  });

  it("money that arrives after the expiry still marks the order Paid for staff to refund", async () => {
    const o = await place("jazzcash");
    const ref = await startJazzCash(o);
    clock += 2 * HOUR;
    expireUnpaidOrders(getDb(), clock);
    await json(await fromGateway(jazzNotice(ref, "000", o.grandTotal), "/api/payments/jazzcash/callback"), 200);
    expect(order(o.id)).toMatchObject({ status: "cancelled", paymentStatus: "paid" });
  });
});

describe("Easypaisa payment (FR-P.2, FR-P.4)", () => {
  it("hops through Confirm.jsf, then marks Paid only from Easypaisa's own inquiry", async () => {
    await json(
      await savePayments({ easypaisa: { enabled: true, sandbox: true, storeId: "4321", hashKey: "0123456789ABCDEF", accountNum: "654321", username: "u", password: "p" } }),
      200,
    );
    let status = "PENDING";
    let amount = 0;
    setGatewayFactory((method, creds) =>
      method === "easypaisa" && creds.easypaisa
        ? new EasypaisaGateway(creds.easypaisa, async (_url, init) => {
            const { orderId } = JSON.parse(String(init.body)) as { orderId: string };
            return Response.json({ responseCode: "0000", orderId, transactionStatus: status, transactionAmount: amount });
          })
        : null,
    );
    const o = await place("easypaisa");
    const res = await json<PayOrderResult>(await pay(o, "easypaisa"), 200);
    if (res.kind !== "redirect") throw new Error("expected a gateway form");
    expect(res.form.action).toBe("https://easypaystg.easypaisa.com.pk/easypay/Index.jsf");
    const ref = res.form.fields.orderRefNum!;

    const step1 = await app.request(`/api/payments/easypaisa/return?auth_token=abc%22%3E`, { headers: { Origin: "https://easypaystg.easypaisa.com.pk" } });
    const html = await step1.text();
    expect(html).toContain('action="https://easypaystg.easypaisa.com.pk/easypay/Confirm.jsf"');
    expect(html).toContain('value="abc&#34;&#62;"'); // escaped
    expect(html).not.toContain('abc">');

    // The browser claims success while Easypaisa still says pending: not paid.
    const pending = await app.request(`/api/payments/easypaisa/return?status=0000&orderRefNumber=${ref}`);
    expect(pending.headers.get("location")).toBe(`/checkout/pay/${o.orderNumber}?result=pending`);
    expect(order(o.id).paymentStatus).toBe("unpaid");
    expect((await payPage(o)).payment.lastAttempt).toBe("pending");

    status = "PAID";
    amount = o.grandTotal / 100;
    await json(await fromGateway(`orderRefNumber=${ref}`, "/api/payments/easypaisa/callback"), 200);
    expect(order(o.id).paymentStatus).toBe("paid");
    expect(getDb().select().from(payments).where(and(eq(payments.gateway, "easypaisa"), eq(payments.gatewayRef, ref))).get()!.status).toBe("paid");
    setGatewayFactory(undefined);
  });
});

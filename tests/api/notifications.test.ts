import { and, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { activityLog, cities, jobs, notificationTemplates, orders } from "@/server/db/schema";
import { seedCities } from "@/server/db/seed/cities";
import { seedNotificationTemplates } from "@/server/db/seed/notification-templates";
import { seedSettings } from "@/server/db/seed/settings";
import { resetEnvCache } from "@/server/lib/env";
import { ResendEmailProvider } from "@/server/notify/resend";
import { setQueue } from "@/server/queue";
import { jobHandlers } from "@/server/queue/handlers";
import { SqliteQueue } from "@/server/queue/sqlite-queue";
import { transition } from "@/server/services/orders";
import { createProduct } from "@/server/services/products";
import { createCategory } from "@/server/services/taxonomy";
import {
  ConsoleEmailProvider,
  ConsoleWhatsAppProvider,
  getEmailProvider,
  setEmailProvider,
  setWhatsAppProvider,
  type EmailMessage,
  type EmailProvider,
  type NotifySendPayload,
} from "@/server/services/whatsapp";
import { productInputSchema } from "@/shared/catalog";
import type { NotificationTemplateDTO } from "@/shared/notifications";
import type { OrderStatus, PlaceOrderResult } from "@/shared/orders";
import { authed, createUser, ORIGIN, signIn } from "../setup/auth";
import { makeActor } from "../setup/catalog";

// Phase 11: order notifications (FR-10.1, FR-10.2, FR-A6.5, FR-A3.2 notification part, D7).

let lahore: number;
let variantId: number;
let adminCookie: string;
let clock: number;
let ipSeq = 0;

beforeAll(() => {
  resetEnvCache();
});

beforeEach(async () => {
  const db = getDb();
  seedSettings(db);
  seedCities(db);
  seedNotificationTemplates(db);
  lahore = db.select().from(cities).all().find((c) => c.name === "Lahore")!.id;
  const categoryId = createCategory(db, makeActor(db), { name: "Notify" }).id;
  const product = createProduct(
    db,
    makeActor(db),
    productInputSchema.parse({
      name: "Notify Tracksuit",
      categoryId,
      price: 449_900,
      status: "published",
      variants: [{ sku: "NT-1", stock: 50 }],
    }),
  );
  variantId = product.variants[0]!.id;
  clock = Date.now();
  setQueue(new SqliteQueue(db, { now: () => clock }));
  await createUser("admin");
  adminCookie = await signIn("admin@zainwear.test");
});

async function expectJson<T>(res: Response, status: number): Promise<T> {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  return JSON.parse(text) as T;
}

async function placeOrder(email = "ayesha@example.com") {
  ipSeq += 1;
  const res = await app.request("/api/checkout/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, "x-forwarded-for": `10.11.0.${ipSeq}` },
    body: JSON.stringify({
      idempotencyKey: crypto.randomUUID(),
      items: [{ variantId, quantity: 1 }],
      customerName: "Ayesha Khan",
      phone: "03001234567",
      email,
      cityId: lahore,
      area: "Model Town",
      addressLine: "House 12, Street 4, Model Town",
      paymentMethod: "cod",
    }),
  });
  const placed = await expectJson<PlaceOrderResult>(res, 201);
  const row = getDb().select().from(orders).where(eq(orders.orderNumber, placed.orderNumber)).get()!;
  return { orderNumber: placed.orderNumber, id: row.id, grandTotal: row.grandTotal };
}

const notifyJobs = () =>
  getDb()
    .select()
    .from(jobs)
    .where(eq(jobs.type, "notify.send"))
    .all()
    .map((j) => j.payload as NotifySendPayload);

const move = (id: number, to: OrderStatus) =>
  transition(getDb(), { orderId: id, to, actor: { type: "admin", userId: null, name: "Admin" }, contactMethod: to === "confirmed" ? "whatsapp" : null });

const templateRow = (event: string, channel: string) =>
  getDb()
    .select()
    .from(notificationTemplates)
    .where(and(eq(notificationTemplates.event, event), eq(notificationTemplates.channel, channel)))
    .get()!;

describe("which status changes send", () => {
  it("queues exactly one message per channel for each notifying status, and none for the others", async () => {
    const o = await placeOrder();
    const counts = () => {
      const all = notifyJobs();
      return {
        whatsapp: all.filter((p) => p.channel === "whatsapp").map((p) => p.event),
        email: all.filter((p) => p.channel === "email").map((p) => p.event),
      };
    };
    expect(counts()).toEqual({ whatsapp: ["order_received"], email: ["order_received"] });

    const steps: Array<[OrderStatus, string | null]> = [
      ["confirmed", "order_confirmed"],
      ["packed", "order_packed"],
      ["shipped", "order_shipped"],
      ["delivered", "order_delivered"],
      ["returned", null],
      ["refunded", "refund_processed"],
    ];
    const expected = ["order_received"];
    for (const [status, event] of steps) {
      move(o.id, status);
      if (event) expected.push(event);
      expect(counts(), `after ${status}`).toEqual({ whatsapp: expected, email: expected });
    }
  });

  it("sends WhatsApp only when the customer gave no email", async () => {
    const o = await placeOrder("");
    move(o.id, "confirmed");
    const all = notifyJobs();
    expect(all.map((p) => [p.channel, p.event])).toEqual([
      ["whatsapp", "order_received"],
      ["whatsapp", "order_confirmed"],
    ]);
    expect(all.every((p) => p.to === "+923001234567")).toBe(true);
  });

  it("a cancelled order queues order_cancelled", async () => {
    const o = await placeOrder();
    move(o.id, "cancelled");
    expect(notifyJobs().map((p) => p.event)).toEqual([
      "order_received",
      "order_received",
      "order_cancelled",
      "order_cancelled",
    ]);
  });

  it("an invalid transition queues nothing", async () => {
    const o = await placeOrder();
    expect(() => move(o.id, "delivered")).toThrow();
    expect(notifyJobs()).toHaveLength(2);
  });
});

describe("template rendering", () => {
  it("fills every variable with the order's details", async () => {
    const o = await placeOrder();
    const [wa, email] = notifyJobs();
    expect(wa!.body).toBe(
      `Hi Ayesha Khan, we've received your order #${o.orderNumber} (Rs. 4,499). Our team will call or WhatsApp you to confirm it. – TotBay`,
    );
    expect(email!.subject).toBe(`We've received your order #${o.orderNumber}`);
    expect(email!.body).toContain(`/orders/track?number=${o.orderNumber}`);
    expect(email!.body).not.toMatch(/\{\{/);
  });

  it("uses the admin's edited text, and skips a channel that is switched off", async () => {
    const wa = templateRow("order_confirmed", "whatsapp");
    const email = templateRow("order_confirmed", "email");
    await expectJson(
      await app.request(
        `/api/admin/notification-templates/${wa.id}`,
        authed(adminCookie, { method: "PATCH", body: JSON.stringify({ body: "Salam {{customer_name}}! #{{order_number}} confirmed." }) }),
      ),
      200,
    );
    await expectJson(
      await app.request(`/api/admin/notification-templates/${email.id}`, authed(adminCookie, { method: "PATCH", body: JSON.stringify({ isActive: false }) })),
      200,
    );
    const o = await placeOrder();
    move(o.id, "confirmed");
    const confirmed = notifyJobs().filter((p) => p.event === "order_confirmed");
    expect(confirmed).toHaveLength(1);
    expect(confirmed[0]).toMatchObject({ channel: "whatsapp", body: `Salam Ayesha Khan! #${o.orderNumber} confirmed.` });
  });

  it("falls back to the default text when the table has no row", async () => {
    getDb().delete(notificationTemplates).run();
    const o = await placeOrder();
    expect(notifyJobs()[0]!.body).toContain(`#${o.orderNumber}`);
  });
});

describe("sending and retries", () => {
  it("delivers through the providers when the queue runs", async () => {
    const wa = new ConsoleWhatsAppProvider();
    const mail = new ConsoleEmailProvider();
    setWhatsAppProvider(wa);
    setEmailProvider(mail);
    const o = await placeOrder();
    const result = await new SqliteQueue(getDb(), { now: () => clock }).process(jobHandlers);
    expect(result).toMatchObject({ succeeded: 2, failed: 0 });
    expect(wa.sent[0]).toMatchObject({ to: "+923001234567" });
    expect(mail.sent[0]).toMatchObject({ to: "ayesha@example.com", subject: `We've received your order #${o.orderNumber}` });
  });

  it("retries a failed email later and then sends it once", async () => {
    let calls = 0;
    const sent: EmailMessage[] = [];
    const flaky: EmailProvider = {
      async sendEmail(message) {
        calls += 1;
        if (calls === 1) throw new Error("SMTP 421 try again later");
        sent.push(message);
      },
    };
    setWhatsAppProvider(new ConsoleWhatsAppProvider());
    setEmailProvider(flaky);
    await placeOrder();
    const queue = new SqliteQueue(getDb(), { now: () => clock });

    const first = await queue.process(jobHandlers);
    expect(first).toMatchObject({ succeeded: 1, retried: 1, failed: 0 });
    expect(sent).toHaveLength(0);
    expect(await queue.process(jobHandlers)).toMatchObject({ claimed: 0 }); // not due yet

    clock += 31_000; // first backoff is 30 s
    expect(await queue.process(jobHandlers)).toMatchObject({ succeeded: 1, retried: 0 });
    expect(sent).toHaveLength(1);
    expect(calls).toBe(2);
  });

  it("uses Resend when RESEND_API_KEY is set, else logs to the console", () => {
    setEmailProvider(undefined);
    resetEnvCache();
    expect(getEmailProvider()).toBeInstanceOf(ConsoleEmailProvider);
    setEmailProvider(undefined);
    process.env.RESEND_API_KEY = "re_test_key";
    resetEnvCache();
    try {
      expect(getEmailProvider()).toBeInstanceOf(ResendEmailProvider);
    } finally {
      delete process.env.RESEND_API_KEY;
      resetEnvCache();
      setEmailProvider(undefined);
    }
  });
});

describe("/api/admin/notification-templates", () => {
  it("lists all 21 templates in event order, admin only", async () => {
    const res = await expectJson<{ templates: NotificationTemplateDTO[] }>(
      await app.request("/api/admin/notification-templates", authed(adminCookie)),
      200,
    );
    expect(res.templates.map((t) => `${t.event}:${t.channel}`)).toEqual([
      "order_received:whatsapp",
      "order_received:email",
      "order_received:push",
      "order_confirmed:whatsapp",
      "order_confirmed:email",
      "order_confirmed:push",
      "order_packed:whatsapp",
      "order_packed:email",
      "order_packed:push",
      "order_shipped:whatsapp",
      "order_shipped:email",
      "order_shipped:push",
      "order_delivered:whatsapp",
      "order_delivered:email",
      "order_delivered:push",
      "order_cancelled:whatsapp",
      "order_cancelled:email",
      "order_cancelled:push",
      "refund_processed:whatsapp",
      "refund_processed:email",
      "refund_processed:push",
    ]);

    await createUser("staff");
    const staff = await signIn("staff@zainwear.test");
    expect((await app.request("/api/admin/notification-templates", authed(staff))).status).toBe(403);
    expect((await app.request("/api/admin/notification-templates", { headers: { origin: ORIGIN } })).status).toBe(401);
    const id = res.templates[0]!.id;
    expect(
      (await app.request(`/api/admin/notification-templates/${id}`, authed(staff, { method: "PATCH", body: JSON.stringify({ isActive: false }) }))).status,
    ).toBe(403);
  });

  it("rejects unknown variables, an empty email subject and a multi-line subject, and logs a good save", async () => {
    const email = templateRow("order_shipped", "email");
    const patch = (body: unknown) =>
      app.request(`/api/admin/notification-templates/${email.id}`, authed(adminCookie, { method: "PATCH", body: JSON.stringify(body) }));

    const unknown = await expectJson<{ error: { fields: Record<string, string[]> } }>(await patch({ body: "Track {{tracking_code}}" }), 422);
    expect(unknown.error.fields.body![0]).toContain("{{tracking_code}}");
    await expectJson(await patch({ subject: "" }), 422);
    await expectJson(await patch({ subject: "Line one\nLine two" }), 422);
    await expectJson(await patch({ body: "" }), 422);

    const ok = await expectJson<{ template: NotificationTemplateDTO }>(
      await patch({ subject: "On its way: #{{order_number}}", body: "Hi {{customer_name}}, it shipped." }),
      200,
    );
    expect(ok.template).toMatchObject({ subject: "On its way: #{{order_number}}", body: "Hi {{customer_name}}, it shipped." });
    const log = getDb().select().from(activityLog).where(eq(activityLog.action, "notification_template.update")).all();
    expect(log).toHaveLength(1);
    expect(log[0]!.entityId).toBe("order_shipped:email");
  });

  it("ignores a subject on a WhatsApp template and 404s an unknown id", async () => {
    const wa = templateRow("order_received", "whatsapp");
    const res = await expectJson<{ template: NotificationTemplateDTO }>(
      await app.request(`/api/admin/notification-templates/${wa.id}`, authed(adminCookie, { method: "PATCH", body: JSON.stringify({ subject: "Hello" }) })),
      200,
    );
    expect(res.template.subject).toBe("");
    expect((await app.request("/api/admin/notification-templates/99999", authed(adminCookie))).status).toBe(404);
  });
});

import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { activityLog, jobs, notificationTemplates, settings } from "@/server/db/schema";
import { seedNotificationTemplates } from "@/server/db/seed/notification-templates";
import { seedSettings } from "@/server/db/seed/settings";
import { setQueue } from "@/server/queue";
import { jobHandlers } from "@/server/queue/handlers";
import { SqliteQueue } from "@/server/queue/sqlite-queue";
import { notifyOrderStatus } from "@/server/services/notifications";
import type { NotifySendPayload } from "@/server/services/whatsapp";
import { updateStoreSettings } from "@/server/services/store-settings";
import type { AdminWhatsAppDTO, WhatsAppMessageKey } from "@/shared/whatsapp";
import { authed, createUser, signIn } from "../setup/auth";
import { makeActor } from "../setup/catalog";

// FR-10.1, D7: automatic WhatsApp messages. Meta is a fake here (a stubbed fetch): no test ever reaches it.

const PHONE_ID = "111222333444";
const ACCOUNT_ID = "555666777888";
const TOKEN = "EAAGtest-token-9876";

interface FakeTemplate {
  name: string;
  language: string;
  status: string;
  rejected_reason?: string;
  definition: Record<string, unknown>;
}
interface SentMessage {
  to: string;
  template: { name: string; language: { code: string }; components: { type: string; parameters: { text: string; parameter_name?: string }[] }[] };
}

let templates: FakeTemplate[];
let sent: SentMessage[];
let calls: string[];
/** Set to make the next matching call fail, like Meta would. */
let failWith: { match: RegExp; status: number; error: Record<string, unknown> } | null;
let newStatus: string;
let queue: SqliteQueue;
let clock: number;
let admin: string;

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function fakeMeta(input: string | URL | Request, init: RequestInit = {}): Promise<Response> {
  const url = new URL(String(input));
  const call = `${init.method ?? "GET"} ${url.pathname}`;
  calls.push(call);
  expect(url.origin).toBe("https://graph.facebook.com");
  const token = new Headers(init.headers).get("authorization");
  if (token !== `Bearer ${TOKEN}`) return answer({ error: { code: 190, message: "Invalid OAuth access token." } }, 401);
  if (failWith?.match.test(call)) return answer({ error: failWith.error }, failWith.status);
  const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};

  if (url.pathname.endsWith(`/${ACCOUNT_ID}/phone_numbers`))
    return answer({ data: [{ id: PHONE_ID, display_phone_number: "+92 300 1234567", verified_name: "Zain Wear" }] });
  if (url.pathname.endsWith(`/${ACCOUNT_ID}/message_templates`)) {
    if (init.method === "POST") {
      const name = String(body.name);
      if (templates.some((item) => item.name === name))
        return answer({ error: { code: 100, error_subcode: 2388024, message: "Invalid parameter" } }, 400);
      templates.push({ name, language: String(body.language), status: newStatus, definition: body });
      return answer({ id: String(templates.length), status: newStatus, category: String(body.category).toUpperCase() });
    }
    return answer({ data: templates.map(({ definition: _definition, ...item }) => item) });
  }
  if (url.pathname.endsWith(`/${PHONE_ID}/messages`)) {
    sent.push(body as unknown as SentMessage);
    return answer({ messages: [{ id: "wamid.1" }] });
  }
  return answer({ error: { code: 100, error_subcode: 33, message: "Object does not exist" } }, 400);
}

beforeEach(async () => {
  const db = getDb();
  seedSettings(db);
  seedNotificationTemplates(db);
  templates = [];
  sent = [];
  calls = [];
  failWith = null;
  newStatus = "PENDING";
  clock = Date.now();
  queue = new SqliteQueue(db, { now: () => clock });
  setQueue(queue);
  vi.stubGlobal("fetch", fakeMeta);
  await createUser("admin");
  admin = await signIn("admin@zainwear.test");
});
afterEach(() => vi.unstubAllGlobals());

async function call<T = AdminWhatsAppDTO>(method: string, path: string, body?: unknown, status = 200, cookie = admin): Promise<T> {
  const res = await app.request(`/api/admin${path}`, authed(cookie, { method, body: body === undefined ? undefined : JSON.stringify(body) }));
  const text = await res.text();
  expect(res.status, text).toBe(status);
  return JSON.parse(text) as T;
}
type ApiFailure = { error: { code: string; message: string; fields?: Record<string, string[]> } };

const connect = () => call("PUT", "/whatsapp/connection", { phoneNumberId: PHONE_ID, businessAccountId: ACCOUNT_ID, accessToken: TOKEN });
const approveAll = () => templates.forEach((item) => (item.status = "APPROVED"));
const row = (dto: AdminWhatsAppDTO, message: WhatsAppMessageKey) => dto.templates.find((item) => item.message === message)!;

/** Connected, all six templates approved and sending switched on. */
async function goLive() {
  await connect();
  newStatus = "APPROVED";
  await call("POST", "/whatsapp/templates");
  await call("PATCH", "/whatsapp", { enabled: true });
}

const order = { orderNumber: "10042", customerName: "Hamza  \n Tariq", phone: "+923214567890", email: null, grandTotal: 449_900 };
const work = () => queue.process(jobHandlers, { limit: 20 });

const otpJob = () =>
  queue.enqueue<NotifySendPayload>("notify.send", {
    channel: "whatsapp",
    event: "otp",
    to: "+923214567890",
    body: "Your code is 482913",
    template: "otp_verify",
    params: { code: "482913" },
  });

describe("connecting", () => {
  it("checks the keys with WhatsApp, keeps the token encrypted and never shows it again", async () => {
    const dto = await connect();
    expect(dto).toMatchObject({
      connected: true,
      enabled: false,
      phoneNumberId: PHONE_ID,
      accessTokenMasked: "****9876",
      displayPhone: "+92 300 1234567",
      verifiedName: "Zain Wear",
    });
    expect(JSON.stringify(await call("GET", "/whatsapp"))).not.toContain(TOKEN);
    const saved = getDb().select().from(settings).where(eq(settings.key, "whatsapp.access_token")).get()!;
    expect(saved.isSecret).toBe(true);
    expect(String(saved.value)).not.toContain(TOKEN);
    const log = getDb().select().from(activityLog).where(eq(activityLog.action, "settings.whatsapp.connect")).all();
    expect(log).toHaveLength(1);
    expect(JSON.stringify(log)).not.toContain(TOKEN);

    // A blank token keeps the saved one.
    await call("PUT", "/whatsapp/connection", { phoneNumberId: PHONE_ID, businessAccountId: ACCOUNT_ID, accessToken: "" });
    expect((await call("GET", "/whatsapp")).connected).toBe(true);
  });

  it("says which value is wrong and saves nothing", async () => {
    const put = (body: object) => call<ApiFailure>("PUT", "/whatsapp/connection", body, 422);
    const good = { phoneNumberId: PHONE_ID, businessAccountId: ACCOUNT_ID, accessToken: TOKEN };
    expect((await put({ ...good, accessToken: undefined })).error.fields).toHaveProperty("accessToken");
    expect((await put({ ...good, accessToken: "wrong" })).error.fields).toHaveProperty("accessToken");
    expect((await put({ ...good, phoneNumberId: "999999999" })).error.fields).toHaveProperty("phoneNumberId");
    expect((await put({ ...good, businessAccountId: "999999999" })).error.fields).toHaveProperty("businessAccountId");
    expect((await put({ ...good, phoneNumberId: "0300 1234567" })).error.fields).toHaveProperty("phoneNumberId");
    expect(await call("GET", "/whatsapp")).toMatchObject({ connected: false, accessTokenMasked: null, phoneNumberId: "" });
  });

  it("is for admins only", async () => {
    await createUser("staff");
    const staff = await signIn("staff@zainwear.test");
    for (const [method, path, body] of [
      ["GET", "/whatsapp"],
      ["PATCH", "/whatsapp", { enabled: true }],
      ["PUT", "/whatsapp/connection", { phoneNumberId: PHONE_ID, businessAccountId: ACCOUNT_ID }],
      ["POST", "/whatsapp/templates"],
      ["POST", "/whatsapp/templates/refresh"],
      ["POST", "/whatsapp/test", { phone: "03001234567" }],
      ["GET", "/whatsapp/test/1"],
    ] as const)
      await call(method, path, body, 403, staff);
    expect(calls).toEqual([]);
  });

  it("can't be switched on before WhatsApp has approved a message", async () => {
    await call("PATCH", "/whatsapp", { enabled: true }, 409);
    await connect();
    await call("PATCH", "/whatsapp", { enabled: true }, 409);
    await call("POST", "/whatsapp/templates");
    await call("PATCH", "/whatsapp", { enabled: true }, 409);
    approveAll();
    await call("POST", "/whatsapp/templates/refresh");
    expect((await call("PATCH", "/whatsapp", { enabled: true })).enabled).toBe(true);
    expect((await call("PATCH", "/whatsapp", { enabled: false })).enabled).toBe(false);
  });
});

describe("message templates", () => {
  it("creates one per message, in the form Meta's docs ask for", async () => {
    await connect();
    const dto = await call("POST", "/whatsapp/templates");
    expect(dto.templates.map((item) => [item.message, item.status])).toEqual([
      ["otp", "in_review"],
      ["order_received", "in_review"],
      ["order_confirmed", "in_review"],
      ["order_packed", "in_review"],
      ["order_shipped", "in_review"],
      ["order_delivered", "in_review"],
      ["order_cancelled", "in_review"],
      ["refund_processed", "in_review"],
    ]);

    expect(templates[0]!.definition).toMatchObject({
      name: "zw_login_code",
      language: "en_US",
      category: "authentication",
      components: [
        { type: "body", add_security_recommendation: true },
        { type: "footer", code_expiration_minutes: 5 },
        { type: "buttons", buttons: [{ type: "otp", otp_type: "copy_code" }] },
      ],
    });
    const received = templates.find((item) => item.name.startsWith("zw_order_received_"))!;
    expect(received.definition).toMatchObject({ category: "utility", parameter_format: "named" });
    const [body] = received.definition.components as { text: string; example: unknown }[];
    // The store name is written in, so the text no longer ends with a variable (Meta refuses that).
    expect(body!.text).toBe(
      "Hi {{customer_name}}, we've received your order #{{order_number}} ({{order_total}}). Our team will call or WhatsApp you to confirm it. – TotBay",
    );
    expect(body!.example).toEqual({
      body_text_named_params: [
        { param_name: "customer_name", example: "Ayesha Khan" },
        { param_name: "order_number", example: "10234" },
        { param_name: "order_total", example: "Rs. 4,499" },
      ],
    });
    for (const item of templates) expect(item.name).toMatch(/^[a-z0-9_]+$/);

    // Pressing the button again creates nothing twice.
    await call("POST", "/whatsapp/templates");
    expect(templates).toHaveLength(8);
  });

  it("looks again later until nothing is in review", async () => {
    await connect();
    await call("POST", "/whatsapp/templates");
    const waiting = () => getDb().select().from(jobs).where(eq(jobs.type, "whatsapp.sync_templates")).all();
    expect(waiting()).toHaveLength(1);
    approveAll();
    clock += 11 * 60_000;
    expect(await work()).toMatchObject({ succeeded: 1 });
    expect((await call("GET", "/whatsapp")).templates.every((item) => item.status === "approved" && item.sending)).toBe(true);
    expect(waiting().filter((job) => job.status === "pending")).toHaveLength(0);
  });

  it("shows why a text was refused and lets a new text be sent", async () => {
    await connect();
    await call("POST", "/whatsapp/templates");
    const item = templates.find((x) => x.name.startsWith("zw_order_confirmed_"))!;
    Object.assign(item, { status: "REJECTED", rejected_reason: "INVALID_FORMAT" });
    const confirmed = row(await call("POST", "/whatsapp/templates/refresh"), "order_confirmed");
    expect(confirmed).toMatchObject({ status: "rejected", sending: false });
    expect(confirmed.problem).toContain("invalid format");

    const saved = getDb().select().from(notificationTemplates).all().find((x) => x.event === "order_confirmed" && x.channel === "whatsapp")!;
    const edit = (body: string) => call<unknown>("PATCH", `/notification-templates/${saved.id}`, { body });
    await edit("Order {{order_number}} is ready for {{customer_name}}");
    expect(row(await call("GET", "/whatsapp"), "order_confirmed").problem).toContain("ends with a variable");
    await call("POST", "/whatsapp/templates");
    expect(templates).toHaveLength(8);

    await edit("Order {{order_number}} is confirmed. Thank you!");
    expect(row(await call("GET", "/whatsapp"), "order_confirmed")).toMatchObject({ changed: true, problem: null });
    expect(row(await call("POST", "/whatsapp/templates"), "order_confirmed")).toMatchObject({ changed: false, status: "in_review" });
    expect(templates).toHaveLength(9);
  });

  it("skips a message that is switched off", async () => {
    await connect();
    getDb().update(notificationTemplates).set({ isActive: false }).where(eq(notificationTemplates.event, "refund_processed")).run();
    expect(row(await call("POST", "/whatsapp/templates"), "refund_processed")).toMatchObject({ status: "off", sending: false });
    expect(templates).toHaveLength(7);
  });

  it("another WhatsApp account starts again, switched off", async () => {
    await goLive();
    const db = getDb();
    db.update(settings).set({ value: "123123123" }).where(eq(settings.key, "whatsapp.business_account_id")).run();
    const dto = await connect();
    expect(dto.enabled).toBe(false);
    expect(dto.templates.every((item) => item.status === "not_created")).toBe(true);
  });
});

describe("sending", () => {
  it("only logs while WhatsApp is not connected or switched off", async () => {
    notifyOrderStatus(getDb(), order, "confirmed");
    expect(await work()).toMatchObject({ succeeded: 1 });
    await connect();
    notifyOrderStatus(getDb(), order, "confirmed");
    expect(await work()).toMatchObject({ succeeded: 1 });
    expect(sent).toEqual([]);
  });

  it("sends an order message with the customer's details filled in", async () => {
    await goLive();
    notifyOrderStatus(getDb(), order, "shipped");
    expect(await work()).toMatchObject({ succeeded: 1, failed: 0 });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      messaging_product: "whatsapp",
      to: "923214567890",
      type: "template",
      template: { language: { code: "en_US" } },
    });
    expect(sent[0]!.template.name).toMatch(/^zw_order_shipped_/);
    // Line breaks and double spaces inside a value are refused by WhatsApp.
    expect(sent[0]!.template.components).toEqual([
      {
        type: "body",
        parameters: [
          { type: "text", parameter_name: "customer_name", text: "Hamza Tariq" },
          { type: "text", parameter_name: "order_number", text: "10042" },
          { type: "text", parameter_name: "order_url", text: expect.stringContaining("/orders/track?number=10042") },
        ],
      },
    ]);
  });

  it("sends a sign-in code in the text and on the copy button", async () => {
    await goLive();
    await otpJob();
    await work();
    expect(sent[0]!.template).toEqual({
      name: "zw_login_code",
      language: { code: "en_US" },
      components: [
        { type: "body", parameters: [{ type: "text", text: "482913" }] },
        { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: "482913" }] },
      ],
    });
  });

  it("keeps sending the approved text until the new one is approved", async () => {
    await goLive();
    const oldName = templates.find((item) => item.name.startsWith("zw_order_confirmed_"))!.name;
    const saved = getDb().select().from(notificationTemplates).all().find((x) => x.event === "order_confirmed" && x.channel === "whatsapp")!;
    newStatus = "PENDING";
    await call<unknown>("PATCH", `/notification-templates/${saved.id}`, { body: "Order {{order_number}} is confirmed. Shukriya!" });
    // Saving queued the new text for approval by itself.
    await work();
    expect(templates.length).toBeGreaterThanOrEqual(7);
    const updatedName = templates.findLast((item) => item.name.startsWith("zw_order_confirmed_"))!.name;
    expect(row(await call("GET", "/whatsapp"), "order_confirmed")).toMatchObject({ status: "in_review", sending: true });

    notifyOrderStatus(getDb(), order, "confirmed");
    await work();
    expect(sent.at(-1)!.template.name).toBe(oldName);

    approveAll();
    await call("POST", "/whatsapp/templates/refresh");
    notifyOrderStatus(getDb(), order, "confirmed");
    await work();
    expect(sent.at(-1)!.template).toMatchObject({ name: updatedName, components: [{ parameters: [{ text: "10042" }] }] });
  });

  it("sends the new store name for approval", async () => {
    await goLive();
    updateStoreSettings(getDb(), makeActor(getDb()), { name: "ZW Sports" });
    await work();
    expect(templates.filter((item) => JSON.stringify(item.definition).includes("ZW Sports"))).toHaveLength(7);
  });

  it("gives up at once on an error that trying again can't fix, and shows it to the admin", async () => {
    await goLive();
    failWith = { match: /messages$/, status: 400, error: { code: 131026, message: "Message undeliverable" } };
    notifyOrderStatus(getDb(), order, "delivered");
    expect(await work()).toMatchObject({ failed: 1, retried: 0 });
    const { failures } = await call("GET", "/whatsapp");
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({ message: "order_delivered", to: "+92321****890" });
    expect(failures[0]!.reason).toContain("can't get WhatsApp messages");
  });

  it("tries again after a busy signal", async () => {
    await goLive();
    failWith = { match: /messages$/, status: 429, error: { code: 130429, message: "Rate limit hit" } };
    notifyOrderStatus(getDb(), order, "delivered");
    expect(await work()).toMatchObject({ failed: 0, retried: 1 });
    failWith = null;
    clock += 60_000;
    expect(await work()).toMatchObject({ succeeded: 1 });
    expect(sent).toHaveLength(1);
  });

  it("waits for a message that is still in review", async () => {
    await goLive();
    const code = templates.find((item) => item.name === "zw_login_code")!;
    code.status = "PENDING";
    await call("POST", "/whatsapp/templates/refresh");
    await otpJob();
    expect(await work()).toMatchObject({ retried: 1 });
    code.status = "APPROVED";
    clock += 60_000;
    expect(await work()).toMatchObject({ succeeded: 1 });
    expect(sent).toHaveLength(1);
  });
});

describe("test message", () => {
  it("goes out before the switch is on, and reports what happened", async () => {
    await call("POST", "/whatsapp/test", { phone: "03001234567" }, 409);
    await connect();
    await call("POST", "/whatsapp/test", { phone: "03001234567" }, 409);
    newStatus = "APPROVED";
    await call("POST", "/whatsapp/templates");
    await call("POST", "/whatsapp/test", { phone: "12345" }, 422);

    const first = await call<{ id: number }>("POST", "/whatsapp/test", { phone: "0300 1234567" }, 202);
    expect(await call("GET", `/whatsapp/test/${first.id}`)).toEqual({ status: "sending", reason: null });
    await work();
    expect(await call("GET", `/whatsapp/test/${first.id}`)).toEqual({ status: "sent", reason: null });
    expect(sent[0]).toMatchObject({ to: "923001234567" });

    failWith = { match: /messages$/, status: 401, error: { code: 190, message: "Session has expired" } };
    const second = await call<{ id: number }>("POST", "/whatsapp/test", { phone: "0300 1234567" }, 202);
    await work();
    const result = await call<{ status: string; reason: string }>("GET", `/whatsapp/test/${second.id}`);
    expect(result.status).toBe("failed");
    expect(result.reason).toContain("access token");
    // Other jobs can't be read through this address.
    const other = await otpJob();
    await call("GET", `/whatsapp/test/${other}`, undefined, 404);
  });
});

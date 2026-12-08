import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { activityLog } from "@/server/db/schema";
import { seedFaqs } from "@/server/db/seed/faqs";
import { seedSystemPages } from "@/server/db/seed/pages";
import { seedSettings } from "@/server/db/seed/settings";
import {
  SYSTEM_PAGE_SLUGS,
  type ContactMessageRow,
  type FaqRow,
  type PageDetail,
  type PageRow,
  type PublicPage,
} from "@/shared/content";
import { authed, createUser, ORIGIN, signIn } from "../setup/auth";

// Phase 9: static pages (FR-11.1, NFR-12), FAQs, contact form + admin inbox. Admin-only management,
// sanitized page HTML (NFR-7), contact rate limit (NFR-7), activity log (FR-A8.2).

type ErrorBody = { error: { code: string; message: string; fields?: Record<string, string[]> } };

let admin: string;
let staff: string;

beforeEach(async () => {
  const db = getDb();
  seedSettings(db);
  seedSystemPages(db);
  seedFaqs(db);
  await createUser("admin");
  await createUser("staff");
  admin = await signIn("admin@zainwear.test");
  staff = await signIn("staff@zainwear.test");
});

async function expectJson<T>(res: Response, status: number): Promise<T> {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  return (text ? JSON.parse(text) : null) as T;
}
const api = (method: string, path: string, body?: unknown, cookie = admin) =>
  app.request(path, authed(cookie, { method, body: body === undefined ? undefined : JSON.stringify(body) }));
const pub = (method: string, path: string, body?: unknown, ip = "10.40.0.1") =>
  app.request(path, {
    method,
    headers: { "Content-Type": "application/json", Origin: ORIGIN, "x-forwarded-for": ip },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const actions = () => getDb().select().from(activityLog).all().map((l) => l.action);

const DIRTY =
  '<h2>Sizes</h2><script>alert(1)</script><p onclick="steal()">Measure <b>chest</b></p>' +
  '<img src=x onerror="alert(1)"><a href="javascript:alert(1)">click</a><iframe src="https://evil.test"></iframe>';
const expectClean = (html: string) => {
  expect(html).not.toMatch(/<script|onerror|onclick|javascript:|<iframe|<img/i);
  expect(html).toContain("<h2>Sizes</h2>");
  expect(html).toContain("<b>chest</b>");
};

// ── Pages ────────────────────────────────────────────────────────────────────
describe("pages", () => {
  it("seeds the five system pages once (idempotent) with sensible draft text", async () => {
    seedSystemPages(getDb());
    const { pages } = await expectJson<{ pages: PageRow[] }>(await api("GET", "/api/admin/pages"), 200);
    const system = pages.filter((p) => p.isSystem);
    expect(system.map((p) => p.slug).sort()).toEqual([...SYSTEM_PAGE_SLUGS].sort());
    for (const slug of SYSTEM_PAGE_SLUGS) {
      const page = await expectJson<PublicPage>(await pub("GET", `/api/pages/${slug}`), 200);
      expect(page.title.length).toBeGreaterThan(2);
      expect(page.bodyHtml.length).toBeGreaterThan(50);
      // The "have a lawyer review this" note may only live in an HTML comment.
      expect(page.bodyHtml.replace(/<!--[\s\S]*?-->/g, "")).not.toMatch(/lawyer/i);
    }
    const returns = await expectJson<PublicPage>(await pub("GET", "/api/pages/return-exchange-policy"), 200);
    expect(returns.bodyHtml).toMatch(/open/i);
    expect(returns.bodyHtml).toMatch(/parcel/i);
  });

  it("creates a page with a generated slug and sanitizes the HTML on save", async () => {
    const created = await expectJson<PageDetail>(
      await api("POST", "/api/admin/pages", { title: "Size Guide", bodyHtml: DIRTY, metaDescription: "Find your fit" }),
      201,
    );
    expect(created).toMatchObject({ slug: "size-guide", title: "Size Guide", isSystem: false, isPublished: true, metaDescription: "Find your fit", metaTitle: null });
    expectClean(created.bodyHtml);
    const page = await expectJson<PublicPage>(await pub("GET", "/api/pages/size-guide"), 200);
    expectClean(page.bodyHtml);
    expect(page.metaDescription).toBe("Find your fit");
    const detail = await expectJson<PageDetail>(await api("GET", `/api/admin/pages/${created.id}`), 200);
    expectClean(detail.bodyHtml);
    expect(actions()).toContain("page.create");
  });

  it("sanitizes on output too (HTML written to the DB outside the service)", async () => {
    getDb().run(sql`update pages set body_html = ${DIRTY} where slug = 'about-us'`);
    expectClean((await expectJson<PublicPage>(await pub("GET", "/api/pages/about-us"), 200)).bodyHtml);
  });

  it("validates input, rejects a taken slug, and 404s unknown ids", async () => {
    const bad = await expectJson<ErrorBody>(await api("POST", "/api/admin/pages", { title: "x", bodyHtml: "" }), 422);
    expect(bad.error.code).toBe("VALIDATION_ERROR");
    expect(bad.error.fields?.title).toBeDefined();
    const taken = await expectJson<ErrorBody>(await api("POST", "/api/admin/pages", { title: "About", slug: "about-us", bodyHtml: "<p>x</p>" }), 409);
    expect(taken.error.code).toBe("SLUG_TAKEN");
    expect((await api("GET", "/api/admin/pages/999999")).status).toBe(404);
    expect((await api("PATCH", "/api/admin/pages/999999", { title: "Nope nope", bodyHtml: "" })).status).toBe(404);
  });

  it("hides unpublished and missing pages from the public endpoint", async () => {
    const p = await expectJson<PageDetail>(await api("POST", "/api/admin/pages", { title: "Eid Sale Terms", bodyHtml: "<p>Soon</p>", isPublished: false }), 201);
    expect((await pub("GET", `/api/pages/${p.slug}`)).status).toBe(404);
    expect((await pub("GET", "/api/pages/does-not-exist")).status).toBe(404);
    const live = await expectJson<PageDetail>(await api("PATCH", `/api/admin/pages/${p.id}`, { title: "Eid Sale Terms", bodyHtml: "<p>Live</p>", isPublished: true }), 200);
    expect(live.isPublished).toBe(true);
    expect((await expectJson<PublicPage>(await pub("GET", `/api/pages/${p.slug}`), 200)).bodyHtml).toContain("Live");
  });

  it("keeps a system page's slug, refuses to delete it (409), and deletes custom pages", async () => {
    const { pages } = await expectJson<{ pages: PageRow[] }>(await api("GET", "/api/admin/pages"), 200);
    const shipping = pages.find((p) => p.slug === "shipping-policy")!;
    const updated = await expectJson<PageDetail>(
      await api("PATCH", `/api/admin/pages/${shipping.id}`, { title: "Shipping & Delivery", slug: "shipping", bodyHtml: "<p>2–5 working days</p>" }),
      200,
    );
    expect(updated).toMatchObject({ slug: "shipping-policy", title: "Shipping & Delivery", isSystem: true });
    expect((await pub("GET", "/api/pages/shipping")).status).toBe(404);
    expect((await expectJson<PublicPage>(await pub("GET", "/api/pages/shipping-policy"), 200)).title).toBe("Shipping & Delivery");

    const refused = await expectJson<ErrorBody>(await api("DELETE", `/api/admin/pages/${shipping.id}`), 409);
    expect(refused.error.code).toBe("SYSTEM_PAGE");
    expect((await pub("GET", "/api/pages/shipping-policy")).status).toBe(200);

    const custom = await expectJson<PageDetail>(await api("POST", "/api/admin/pages", { title: "Wholesale", bodyHtml: "<p>x</p>" }), 201);
    const renamed = await expectJson<PageDetail>(await api("PATCH", `/api/admin/pages/${custom.id}`, { title: "Wholesale", slug: "bulk-orders", bodyHtml: "<p>x</p>" }), 200);
    expect(renamed.slug).toBe("bulk-orders");
    expect((await api("DELETE", `/api/admin/pages/${custom.id}`)).status).toBe(204);
    expect((await api("GET", `/api/admin/pages/${custom.id}`)).status).toBe(404);
    expect(actions()).toEqual(expect.arrayContaining(["page.update", "page.delete"]));
  });

  it("is Admin only: 401 without a session, 403 for Staff", async () => {
    expect((await app.request("/api/admin/pages", { headers: { origin: ORIGIN } })).status).toBe(401);
    expect((await api("GET", "/api/admin/pages", undefined, staff)).status).toBe(403);
    expect((await api("POST", "/api/admin/pages", { title: "Staff page", bodyHtml: "" }, staff)).status).toBe(403);
  });
});

describe("page preview", () => {
  it("cleans a draft body the same way saving does, writes nothing and needs content access", async () => {
    const before = actions().length;
    const { html } = await expectJson<{ html: string }>(await api("POST", "/api/admin/pages/preview", { bodyHtml: DIRTY }), 200);
    expectClean(html);
    expect(actions()).toHaveLength(before);
    expect((await pub("POST", "/api/admin/pages/preview", { bodyHtml: DIRTY })).status).toBe(401);
    expect((await api("POST", "/api/admin/pages/preview", { bodyHtml: 1 })).status).toBe(422);
  });
});

// ── FAQs ─────────────────────────────────────────────────────────────────────
describe("FAQs", () => {
  const listAdmin = async () => (await expectJson<{ faqs: FaqRow[] }>(await api("GET", "/api/admin/faqs"), 200)).faqs;
  const listPublic = async () => (await expectJson<{ faqs: Array<Record<string, unknown>> }>(await pub("GET", "/api/faqs"), 200)).faqs;

  it("seeds about five FAQs once, covering COD, delivery, open parcel, exchange and tracking", async () => {
    seedFaqs(getDb());
    const faqs = await listAdmin();
    expect(faqs.length).toBeGreaterThanOrEqual(5);
    expect(faqs.length).toBeLessThanOrEqual(8);
    const text = faqs.map((f) => `${f.question} ${f.answer}`).join(" ").toLowerCase();
    for (const word of ["cash on delivery", "deliver", "open", "exchange", "track"]) expect(text).toContain(word);
  });

  it("CRUD + reorder; public list shows active FAQs only, in order, with only id/question/answer", async () => {
    const created = await expectJson<FaqRow>(await api("POST", "/api/admin/faqs", { question: "Do you deliver to Gilgit?", answer: "Yes,\nin 5–7 days." }), 201);
    expect(created).toMatchObject({ isActive: true, answer: "Yes,\nin 5–7 days." });
    let faqs = await listAdmin();
    expect(faqs.at(-1)!.id).toBe(created.id);

    const pubFaqs = await listPublic();
    expect(pubFaqs.at(-1)).toEqual({ id: created.id, question: "Do you deliver to Gilgit?", answer: "Yes,\nin 5–7 days." });

    await expectJson<FaqRow>(await api("PATCH", `/api/admin/faqs/${created.id}`, { question: "Do you deliver to Gilgit?", answer: "Yes.", isActive: false }), 200);
    expect((await listPublic()).map((f) => f.id)).not.toContain(created.id);
    expect((await expectJson<FaqRow>(await api("GET", `/api/admin/faqs/${created.id}`), 200)).isActive).toBe(false);

    const reversed = faqs.map((f) => f.id).reverse();
    const reordered = await expectJson<{ faqs: FaqRow[] }>(await api("PATCH", "/api/admin/faqs/order", { ids: reversed }), 200);
    expect(reordered.faqs.map((f) => f.id)).toEqual(reversed);
    faqs = await listAdmin();
    expect(faqs.map((f) => f.id)).toEqual(reversed);
    expect((await listPublic()).map((f) => f.id)).toEqual(reversed.filter((id) => id !== created.id));

    expect((await api("DELETE", `/api/admin/faqs/${created.id}`)).status).toBe(204);
    expect((await api("GET", `/api/admin/faqs/${created.id}`)).status).toBe(404);
    expect(actions()).toEqual(expect.arrayContaining(["faq.create", "faq.update", "faq.reorder", "faq.delete"]));
  });

  it("validates FAQ input and reorder ids", async () => {
    const bad = await expectJson<ErrorBody>(await api("POST", "/api/admin/faqs", { question: "COD?", answer: "" }), 422);
    expect(Object.keys(bad.error.fields ?? {}).sort()).toEqual(["answer", "question"]);
    const res = await api("PATCH", "/api/admin/faqs/order", { ids: [999999] });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });

  it("is Admin only", async () => {
    expect((await api("GET", "/api/admin/faqs", undefined, staff)).status).toBe(403);
    expect((await api("POST", "/api/admin/faqs", { question: "Staff question?", answer: "Yes" }, staff)).status).toBe(403);
    expect((await app.request("/api/admin/faqs", { headers: { origin: ORIGIN } })).status).toBe(401);
  });
});

// ── Contact ──────────────────────────────────────────────────────────────────
describe("contact form + inbox", () => {
  const message = (extra: Record<string, unknown> = {}) => ({
    name: "Ayesha Khan",
    phone: "0300 1234567",
    email: "",
    message: "Is the navy tracksuit available in XL?",
    ...extra,
  });
  type Inbox = { messages: ContactMessageRow[]; total: number; unread: number; page: number; pageSize: number };
  const inbox = async (qs = "") => expectJson<Inbox>(await api("GET", `/api/admin/contact-messages${qs}`), 200);

  it("stores a message and shows it unread in the admin inbox with WhatsApp/Call links", async () => {
    expect(await expectJson(await pub("POST", "/api/contact", message()), 201)).toEqual({ ok: true });
    await expectJson(await pub("POST", "/api/contact", message({ name: "Bilal", phone: "+923211112222", email: "bilal@example.com" })), 201);
    const box = await inbox();
    expect(box).toMatchObject({ total: 2, unread: 2, page: 1 });
    expect(box.messages[0]).toMatchObject({ name: "Bilal", phone: "+923211112222", email: "bilal@example.com", isRead: false }); // newest first
    const ayesha = box.messages[1]!;
    expect(ayesha).toMatchObject({ name: "Ayesha Khan", phone: "+923001234567", email: null, message: "Is the navy tracksuit available in XL?" });
    expect(ayesha.whatsappUrl).toMatch(/^https:\/\/wa\.me\/923001234567/);
    expect(ayesha.telUrl).toBe("tel:+923001234567");
  });

  it("validates the form with friendly field errors", async () => {
    const bad = await expectJson<ErrorBody>(await pub("POST", "/api/contact", { name: "A", phone: "12345", email: "nope", message: "hi" }), 422);
    expect(bad.error.code).toBe("VALIDATION_ERROR");
    expect(Object.keys(bad.error.fields ?? {}).sort()).toEqual(["email", "message", "name", "phone"]);
    expect(bad.error.fields!.message![0]).toMatch(/little more/);
    expect((await inbox()).total).toBe(0);
  });

  it("is rate-limited to 5 per 10 minutes per IP: the 6th gets 429 (NFR-7)", async () => {
    const ip = "10.41.0.9";
    for (let i = 0; i < 5; i++) expect((await pub("POST", "/api/contact", message(), ip)).status).toBe(201);
    const limited = await expectJson<ErrorBody>(await pub("POST", "/api/contact", message(), ip), 429);
    expect(limited.error.code).toBe("RATE_LIMITED");
    expect(limited.error.message.length).toBeGreaterThan(5);
    expect((await pub("POST", "/api/contact", message(), "10.41.0.10")).status).toBe(201);
    expect((await inbox()).total).toBe(6);
  });

  it("blocks cross-site form posts (CSRF; cross-site JSON needs a CORS preflight that is never allowed)", async () => {
    const res = await app.request("/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: "https://evil.example", "x-forwarded-for": "10.40.0.2" },
      body: new URLSearchParams({ name: "Evil", phone: "03001234567", message: "Cross-site message here" }).toString(),
    });
    expect(res.status).toBe(403);
    expect((await inbox()).total).toBe(0);
  });

  it("paginates the inbox and counts unread across pages", async () => {
    for (let i = 0; i < 3; i++) await pub("POST", "/api/contact", message({ name: `Guest ${i}` }), `10.42.0.${i}`);
    const page1 = await inbox("?pageSize=2");
    expect(page1).toMatchObject({ total: 3, unread: 3, pageSize: 2 });
    expect(page1.messages).toHaveLength(2);
    expect((await inbox("?pageSize=2&page=2")).messages).toHaveLength(1);
  });

  it("filters unread, marks read/unread, deletes and logs each action", async () => {
    await pub("POST", "/api/contact", message());
    await pub("POST", "/api/contact", message({ name: "Bilal" }));
    const [first, second] = (await inbox()).messages;
    const read = await expectJson<ContactMessageRow>(await api("PATCH", `/api/admin/contact-messages/${first!.id}`, { isRead: true }), 200);
    expect(read.isRead).toBe(true);
    const unreadBox = await inbox("?unread=1");
    expect(unreadBox.messages.map((m) => m.id)).toEqual([second!.id]);
    expect(unreadBox.unread).toBe(1);
    expect((await inbox()).total).toBe(2);
    expect((await expectJson<ContactMessageRow>(await api("PATCH", `/api/admin/contact-messages/${first!.id}`, { isRead: false }), 200)).isRead).toBe(false);
    expect((await inbox()).unread).toBe(2);
    expect((await api("DELETE", `/api/admin/contact-messages/${second!.id}`)).status).toBe(204);
    expect((await inbox()).messages.map((m) => m.id)).toEqual([first!.id]);
    expect((await api("PATCH", "/api/admin/contact-messages/999999", { isRead: true })).status).toBe(404);
    expect(actions()).toEqual(expect.arrayContaining(["contact_message.read", "contact_message.unread", "contact_message.delete"]));
  });

  it("the inbox is Admin only", async () => {
    await pub("POST", "/api/contact", message());
    expect((await api("GET", "/api/admin/contact-messages", undefined, staff)).status).toBe(403);
    const id = (await inbox()).messages[0]!.id;
    expect((await api("PATCH", `/api/admin/contact-messages/${id}`, { isRead: true }, staff)).status).toBe(403);
    expect((await api("DELETE", `/api/admin/contact-messages/${id}`, undefined, staff)).status).toBe(403);
    expect((await app.request("/api/admin/contact-messages", { headers: { origin: ORIGIN } })).status).toBe(401);
  });
});

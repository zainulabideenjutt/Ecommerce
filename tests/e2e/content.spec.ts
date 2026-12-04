import Database from "better-sqlite3";
import { expect, test, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";

// Phase 9: static pages (FR-11.1), FAQs and the contact form + admin inbox, at 375 / 768 / 1280 px.
// Each run creates its own page / FAQ / message and deletes it afterwards; system pages are only read.

const MUTATION_HEADERS = { Origin: "http://localhost:3000" };
const noOverflow = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;

test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");
test.use({ storageState: ADMIN_STATE });

// Contact, sign-in and checkout are rate-limited per IP (NFR-7); every local run shares one IP.
test.beforeAll(() => {
  const db = new Database(`${process.env.DATA_DIR ?? "./.data"}/store.db`);
  try {
    db.pragma("busy_timeout = 5000");
    db.prepare("delete from rate_limits where key like 'auth:%' or key like 'contact:%'").run();
  } finally {
    db.close();
  }
});

const code = (testInfo: TestInfo) =>
  `${testInfo.project.name.replace(/[^a-z0-9]/gi, "").slice(0, 6)}${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`.toLowerCase();

async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
}

async function adminApi(playwright: { request: { newContext: (o: object) => Promise<APIRequestContext> } }, testInfo: TestInfo) {
  return playwright.request.newContext({ baseURL: testInfo.project.use.baseURL, storageState: ADMIN_STATE });
}

test("admin adds and edits a page and sees it at /pages/<slug>; system pages keep slug and can't be deleted", async ({ page, playwright }, testInfo) => {
  test.setTimeout(90_000);
  const c = code(testInfo);
  const title = `Size Guide ${c}`;
  const slug = `size-guide-${c}`;
  const api = await adminApi(playwright, testInfo);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    // System page: URL name read-only, no Delete.
    const { pages } = (await (await api.get("/api/admin/pages")).json()) as { pages: Array<{ id: number; slug: string }> };
    const shipping = pages.find((p) => p.slug === "shipping-policy")!;
    await open(page, `/admin/pages/${shipping.id}`);
    await expect(page.getByLabel("URL name")).not.toBeEditable();
    await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);
    expect(await page.evaluate(noOverflow)).toBe(0);

    // New page.
    await open(page, "/admin/pages");
    await expect(page.getByRole("heading", { level: 1, name: "Pages" })).toBeVisible();
    await expect(page.getByTestId("page-row-return-exchange-policy")).toBeVisible();
    expect(await page.evaluate(noOverflow)).toBe(0);
    await page.getByRole("link", { name: "Add page" }).click();
    await expect(page).toHaveURL(/\/admin\/pages\/new$/);
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Title", { exact: true }).fill(title);
    await page.getByLabel("URL name").fill(slug);
    await page.getByRole("textbox", { name: "Content" }).fill("Measure your chest before you order.");
    await page.getByLabel("SEO title").fill(`Size guide ${c}`);
    await page.getByRole("button", { name: "Add page" }).click();
    await expect(page.getByText("Page added")).toBeVisible();
    // Back on the list; open the new page from its row to edit it.
    await expect(page).toHaveURL(/\/admin\/pages$/);
    // The toast can sit over the new row. Sonner keeps a toast open while the pointer rests on it (the pointer is
    // still where "Add page" was), so move the pointer away and let the toast close before tapping the row.
    await page.mouse.move(0, 0);
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 15_000 });
    await page.getByTestId(`page-row-${slug}`).getByRole("link", { name: title }).first().click();
    await expect(page).toHaveURL(/\/admin\/pages\/\d+$/);
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(noOverflow)).toBe(0);
    const editor = page.getByRole("textbox", { name: "Content" });
    await editor.fill(`Chest 38–40 is Medium (${c}).`);
    await page.getByRole("button", { name: "Save page" }).click();
    await expect(page.getByText("Page saved")).toBeVisible();

    // Storefront.
    const res = await page.goto(`/pages/${slug}`);
    expect(res?.status()).toBe(200);
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByTestId("page-body")).toContainText(`Chest 38–40 is Medium (${c}).`);
    await expect(page).toHaveTitle(new RegExp(`Size guide ${c}`));
    expect(await page.evaluate(noOverflow)).toBe(0);

    // A system policy page renders too.
    await open(page, "/pages/return-exchange-policy");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByTestId("page-body")).toContainText(/parcel/i);
    expect(errors).toEqual([]);
  } finally {
    const { pages } = (await (await api.get("/api/admin/pages")).json()) as { pages: Array<{ id: number; slug: string }> };
    const mine = pages.find((p) => p.slug === slug);
    if (mine) await api.delete(`/api/admin/pages/${mine.id}`, { headers: MUTATION_HEADERS });
    await api.dispose();
  }
});

test("admin adds an FAQ and sees it on /faqs", async ({ page, playwright }, testInfo) => {
  test.setTimeout(90_000);
  const c = code(testInfo);
  const question = `Do you deliver to Skardu (${c})?`;
  const api = await adminApi(playwright, testInfo);
  try {
    await open(page, "/admin/faqs");
    await expect(page.getByRole("heading", { level: 1, name: "FAQs" })).toBeVisible();
    expect(await page.evaluate(noOverflow)).toBe(0);
    await page.getByRole("link", { name: "Add FAQ" }).click();
    await expect(page).toHaveURL(/\/admin\/faqs\/new$/);
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Question", { exact: true }).fill(question);
    await page.getByLabel("Answer", { exact: true }).fill(`Yes, in 5 to 7 working days. ${c}`);
    await page.getByRole("button", { name: "Add FAQ" }).click();
    await expect(page.getByText(/FAQ (added|saved)/).first()).toBeVisible();

    await open(page, "/faqs");
    await expect(page.getByRole("heading", { level: 1, name: "Frequently asked questions" })).toBeVisible();
    const trigger = page.getByRole("button", { name: question });
    await expect(trigger).toBeVisible();
    await trigger.click();
    await expect(page.getByText(`Yes, in 5 to 7 working days. ${c}`)).toBeVisible();
    expect(await page.evaluate(noOverflow)).toBe(0);
  } finally {
    const { faqs } = (await (await api.get("/api/admin/faqs")).json()) as { faqs: Array<{ id: number; question: string }> };
    const mine = faqs.find((f) => f.question === question);
    if (mine) await api.delete(`/api/admin/faqs/${mine.id}`, { headers: MUTATION_HEADERS });
    await api.dispose();
  }
});

test("a guest sends the contact form; admin sees it in /admin/messages and marks it read", async ({ browser, page, playwright }, testInfo) => {
  test.setTimeout(90_000);
  const c = code(testInfo);
  const name = `QA Guest ${c}`;
  const api = await adminApi(playwright, testInfo);
  const guestCtx = await browser.newContext({ ...testInfo.project.use, storageState: undefined });
  try {
    const guest = await guestCtx.newPage();
    const errors: string[] = [];
    guest.on("pageerror", (e) => errors.push(e.message));
    await open(guest, "/contact");
    await expect(guest.getByRole("heading", { level: 1, name: "Contact us" })).toBeVisible();
    expect(await guest.evaluate(noOverflow)).toBe(0);

    // Server-side validation shows under the fields.
    await guest.getByLabel("Your name").fill(name);
    await guest.getByLabel("Mobile number").fill("12345");
    await guest.getByLabel("Message").fill("Is the navy tracksuit available in XL?");
    await guest.getByRole("button", { name: "Send message" }).click();
    await expect(guest.getByTestId("contact-success")).toHaveCount(0);

    await guest.getByLabel("Mobile number").fill("0300 1234567");
    await guest.getByRole("button", { name: "Send message" }).click();
    await expect(guest.getByTestId("contact-success")).toBeVisible();
    await expect(guest.getByRole("heading", { name: "Message sent" })).toBeVisible();
    expect(errors).toEqual([]);

    // Admin inbox.
    const box = (await (await api.get("/api/admin/contact-messages?unread=1")).json()) as { messages: Array<{ id: number; name: string }> };
    const msg = box.messages.find((m) => m.name === name);
    expect(msg, "message reached the inbox").toBeTruthy();
    await open(page, "/admin/messages?unread=1");
    await expect(page.getByRole("heading", { level: 1, name: "Messages" })).toBeVisible();
    const row = page.getByTestId(`message-${msg!.id}`);
    await expect(row).toBeVisible();
    await expect(row).toHaveAttribute("data-read", "false");
    await expect(row).toContainText("Is the navy tracksuit available in XL?");
    await expect(row.getByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", /wa\.me\/923001234567/);
    await expect(row.getByRole("link", { name: "Call" })).toHaveAttribute("href", "tel:+923001234567");
    expect(await page.evaluate(noOverflow)).toBe(0);
    await row.getByRole("button", { name: "Mark as read" }).click();

    await open(page, "/admin/messages");
    await expect(page.getByTestId(`message-${msg!.id}`)).toHaveAttribute("data-read", "true");
    const after = (await (await api.get("/api/admin/contact-messages?unread=1")).json()) as { messages: Array<{ id: number }> };
    expect(after.messages.map((m) => m.id)).not.toContain(msg!.id);
  } finally {
    const all = (await (await api.get("/api/admin/contact-messages")).json()) as { messages: Array<{ id: number; name: string }> };
    for (const m of all.messages.filter((x) => x.name === name)) await api.delete(`/api/admin/contact-messages/${m.id}`, { headers: MUTATION_HEADERS });
    await guestCtx.close();
    await api.dispose();
  }
});

import Database from "better-sqlite3";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";

// Stage 1 gate (docs/PHASES.md): browse → cart → COD checkout → admin confirm → cancel, at 375 and 1280.
// The shopper is a guest; the admin uses the saved admin session in its own browser context.

const MUTATION_HEADERS = { Origin: "http://localhost:3000" };
const noOverflow = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;
const visibleButton = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).locator("visible=true").first();

test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");
test.skip(({ viewport }) => viewport?.width === 768, "Stage 1 gate runs at 375 and 1280");

test.beforeAll(() => {
  const db = new Database(`${process.env.DATA_DIR ?? "./.data"}/store.db`);
  try {
    db.pragma("busy_timeout = 5000");
    db.prepare("delete from rate_limits where key like 'checkout%' or key like 'lookup%'").run();
  } finally {
    db.close();
  }
});

async function json<T>(res: Awaited<ReturnType<APIRequestContext["get"]>>): Promise<T> {
  if (!res.ok()) throw new Error(`${res.url()} failed (${res.status()}): ${await res.text()}`);
  return (await res.json()) as T;
}

// One shared category for every run (categories with order history can't be deleted).
async function sharedCategory(request: APIRequestContext): Promise<{ id: number; slug: string }> {
  const find = async () =>
    ((await (await request.get("/api/admin/categories")).json()).categories as Array<{ id: number; slug: string }>).find((c) => c.slug === "stage1-qa");
  const found = await find();
  if (found) return found;
  const res = await request.post("/api/admin/categories", { data: { name: "Stage 1 QA", slug: "stage1-qa" }, headers: MUTATION_HEADERS });
  if (res.ok()) return (await res.json()) as { id: number; slug: string };
  const raced = await find();
  if (!raced) throw new Error(`Could not create the Stage 1 QA category (${res.status()})`);
  return raced;
}

async function stockOf(request: APIRequestContext, productId: number): Promise<number> {
  const body = await json<{ variants: { stock: number }[] }>(await request.get(`/api/admin/products/${productId}`));
  return body.variants[0]!.stock;
}

test("Stage 1: guest browses, checks out with COD; admin confirms and cancels; stock comes back", async ({ page, browser, playwright }, testInfo) => {
  test.setTimeout(150_000);
  const admin = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL, storageState: ADMIN_STATE });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const code = `${testInfo.project.name.replace(/[^a-z0-9]/gi, "").slice(0, 6)}${Date.now().toString(36).slice(-5)}`.toLowerCase();
  const productName = `Stage One Tracksuit ${code}`;
  const phone = `0301${String(Math.floor(Math.random() * 10_000_000)).padStart(7, "0")}`;
  let productId: number | null = null;

  try {
    const category = await sharedCategory(admin);
    const product = await json<{ id: number; slug: string }>(
      await admin.post("/api/admin/products", {
        data: { name: productName, slug: `stage-one-${code}`, categoryId: category.id, price: 299_900, status: "published", variants: [{ sku: `S1-${code.toUpperCase()}`, stock: 4 }] },
        headers: MUTATION_HEADERS,
      }),
    );
    productId = product.id;

    // Browse: home → category listing → product page.
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(noOverflow)).toBe(0);
    await page.goto(`/${category.slug}?sort=newest`);
    await page.waitForLoadState("networkidle");
    await page.getByRole("link", { name: new RegExp(productName) }).first().click();
    await expect(page).toHaveURL(new RegExp(`/${category.slug}/stage-one-${code}$`));
    await expect(page.getByRole("heading", { level: 1, name: productName })).toBeVisible();
    await page.waitForLoadState("networkidle");

    // Cart: add 2, check the bag.
    await page.getByRole("button", { name: "Increase quantity" }).locator("visible=true").first().click();
    await visibleButton(page, "Add to bag").click();
    await expect(page.getByTestId("cart-drawer")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("banner").getByRole("button", { name: "Bag, 2 items" })).toBeVisible();
    await page.goto("/cart");
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("cart-line-total")).toHaveText("Rs. 5,998");
    expect(await page.evaluate(noOverflow)).toBe(0);
    await page.getByRole("link", { name: "Proceed to checkout" }).locator("visible=true").first().click();
    await expect(page).toHaveURL(/\/checkout$/);
    await page.waitForLoadState("networkidle");

    // COD checkout.
    await page.getByLabel("Full name").fill("Bilal Raza");
    await page.getByLabel("Mobile number").fill(phone);
    await page.getByRole("combobox", { name: "City" }).click();
    await page.getByRole("option", { name: "Karachi", exact: true }).click();
    await page.getByLabel("Full address").fill("Flat 3, Block 7, Gulshan-e-Iqbal");
    await expect(page.getByTestId("checkout-total")).toHaveText("Rs. 5,998");
    await page.getByRole("radio", { name: /Cash on Delivery/ }).check();
    expect(await page.evaluate(noOverflow)).toBe(0);
    await visibleButton(page, "Place order").click();
    await expect(page).toHaveURL(/\/order-received\/\d+/, { timeout: 15_000 });
    await expect(page.getByRole("heading", { name: "We have received your order" })).toBeVisible();
    const orderNumber = (await page.getByTestId("order-number").innerText()).trim();
    expect(await stockOf(admin, product.id)).toBe(2);

    // Admin: find it in the pending queue, confirm via WhatsApp, then cancel with a reason.
    const adminCtx = await browser.newContext({ storageState: ADMIN_STATE, viewport: page.viewportSize() ?? undefined });
    const adminPage = await adminCtx.newPage();
    adminPage.on("pageerror", (e) => errors.push(`admin: ${e.message}`));
    await adminPage.goto("/admin/orders/pending");
    await adminPage.waitForLoadState("networkidle");
    await adminPage.getByRole("searchbox", { name: "Search pending orders" }).fill(phone);
    await adminPage.getByRole("searchbox", { name: "Search pending orders" }).press("Enter");
    await expect(adminPage).toHaveURL(new RegExp(`/admin/orders/pending\\?q=${phone}`));
    await adminPage.waitForLoadState("networkidle");
    const card = adminPage.getByTestId(`pending-card-${orderNumber}`);
    await expect(card).toBeVisible();
    await card.getByRole("button", { name: "Confirm", exact: true }).click();
    await adminPage.getByRole("radio", { name: "WhatsApp" }).click();
    await adminPage.getByLabel("Note").fill("Confirmed on WhatsApp");
    await adminPage.getByRole("button", { name: "Confirm order" }).click();
    await expect(card).toHaveCount(0);

    const list = await json<{ orders: { id: number; orderNumber: string }[] }>(await admin.get(`/api/admin/orders?q=${phone}`));
    const id = list.orders.find((o) => o.orderNumber === orderNumber)!.id;
    await adminPage.goto(`/admin/orders/${id}`);
    await adminPage.waitForLoadState("networkidle");
    const status = adminPage.getByTestId("order-status").locator("visible=true").first();
    await expect(status).toHaveText("Confirmed");
    await visibleButton(adminPage, "Cancel order").click();
    const dialog = adminPage.getByRole("alertdialog").or(adminPage.getByRole("dialog"));
    await dialog.getByLabel("Reason").fill("Customer changed their mind");
    await dialog.getByRole("button", { name: "Cancel order" }).click();
    await expect(status).toHaveText("Cancelled");
    expect(await adminPage.evaluate(noOverflow)).toBe(0);
    await adminCtx.close();
    expect(await stockOf(admin, product.id)).toBe(4);

    // The guest sees the cancellation on their order page.
    await page.goto(`/orders/${orderNumber}`);
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("order-status")).toContainText(/cancelled/i);
    expect(errors).toEqual([]);
  } finally {
    if (productId) await admin.delete(`/api/admin/products/${productId}`, { headers: MUTATION_HEADERS }).catch(() => {});
    await admin.dispose();
  }
});

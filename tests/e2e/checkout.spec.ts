import Database from "better-sqlite3";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";

// Phase 7: guest COD checkout end to end (FR-6 steps 1–5, FR-6.1, FR-6.2, FR-6.3, FR-8.2, FR-8.3,
// FR-8.4, FR-C.1, NFR-12): add to bag → checkout → order received → recent orders → detail →
// cancel; then track the order from a fresh browser by number + phone. Runs at 375 / 768 / 1280 px.
// The page is a guest; only the seeding request context carries the admin session.

const MUTATION_HEADERS = { Origin: "http://localhost:3000" };
const noOverflow = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;

test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");

// Checkout and lookup are rate-limited per IP (NFR-7); every local run shares one IP.
test.beforeAll(() => {
  const db = new Database(`${process.env.DATA_DIR ?? "./.data"}/store.db`);
  try {
    db.pragma("busy_timeout = 5000");
    db.prepare("delete from rate_limits where key like 'checkout%' or key like 'lookup%' or key like 'order%'").run();
  } finally {
    db.close();
  }
});

interface Fixture {
  productId: number;
  productUrl: string;
  productName: string;
  variantId: number;
}

async function post<T>(request: APIRequestContext, url: string, data: unknown): Promise<T> {
  const res = await request.post(url, { data, headers: MUTATION_HEADERS });
  if (!res.ok()) throw new Error(`POST ${url} failed (${res.status()}): ${await res.text()}`);
  return (await res.json()) as T;
}

// One shared category for every run (see cart.spec.ts): categories with order history can't be deleted.
async function sharedCategory(request: APIRequestContext): Promise<{ id: number; slug: string }> {
  const find = async () => {
    const tree = (await (await request.get("/api/admin/categories")).json()).categories as Array<{ id: number; slug: string }>;
    return tree.find((c) => c.slug === "checkout-qa");
  };
  const found = await find();
  if (found) return found;
  const res = await request.post("/api/admin/categories", { data: { name: "Checkout QA", slug: "checkout-qa" }, headers: MUTATION_HEADERS });
  if (res.ok()) return (await res.json()) as { id: number; slug: string };
  const raced = await find();
  if (!raced) throw new Error(`Could not create the Checkout QA category (${res.status()}): ${await res.text()}`);
  return raced;
}

async function seed(request: APIRequestContext, projectName: string, stock: number, extra: Record<string, unknown> = {}): Promise<Fixture> {
  const code = `${projectName.replace(/[^a-z0-9]/gi, "").slice(0, 6)}${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`.toLowerCase();
  const category = await sharedCategory(request);
  const productName = `Checkout Tracksuit ${code}`;
  const product = await post<{ id: number; slug: string; variants: { id: number }[] }>(request, "/api/admin/products", {
    name: productName,
    slug: `checkout-tracksuit-${code}`,
    categoryId: category.id,
    price: 349_900,
    status: "published",
    variants: [{ sku: `CHK-${code.toUpperCase()}`, stock }],
    ...extra,
  });
  return { productId: product.id, productUrl: `/${category.slug}/${product.slug}`, productName, variantId: product.variants[0]!.id };
}

async function variantStock(request: APIRequestContext, productId: number): Promise<number> {
  const res = await request.get(`/api/admin/products/${productId}`);
  const body = (await res.json()) as { variants?: { stock: number }[]; product?: { variants: { stock: number }[] } };
  return (body.variants ?? body.product!.variants)[0]!.stock;
}

const randomPhone = () => `0300${String(Math.floor(Math.random() * 10_000_000)).padStart(7, "0")}`;
const visibleButton = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).locator("visible=true").first();

test("guest places a COD order, sees it in My orders, cancels it, and tracks it from another browser (FR-6, FR-6.3, FR-8.3, FR-8.4)", async ({
  page,
  browser,
  playwright,
}, testInfo) => {
  test.setTimeout(120_000);
  const admin = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL, storageState: ADMIN_STATE });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let f: Fixture | null = null;
  try {
    f = await seed(admin, testInfo.project.name, 5);
    const phone = randomPhone();

    // Empty bag → friendly empty state on /checkout.
    await page.goto("/checkout");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "Your bag is empty" })).toBeVisible();

    // 1. Add to bag (qty 2) and go to checkout from the bag.
    await page.goto(f.productUrl);
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Increase quantity" }).locator("visible=true").first().click();
    await visibleButton(page, "Add to bag").click();
    await expect(page.getByTestId("cart-drawer")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("banner").getByRole("button", { name: "Bag, 2 items" })).toBeVisible();
    await page.goto("/cart");
    await page.waitForLoadState("networkidle");
    await page.getByRole("link", { name: "Proceed to checkout" }).locator("visible=true").first().click();
    await expect(page).toHaveURL(/\/checkout$/);
    await expect(page.getByRole("heading", { name: "Checkout", level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");

    // 2. Details. Server-priced summary.
    await page.getByLabel("Full name").fill("Ayesha Khan");
    await page.getByLabel("Mobile number").fill(phone);
    await page.getByRole("combobox", { name: "City" }).click();
    await page.getByRole("option", { name: "Lahore", exact: true }).click();
    await page.getByLabel("Full address").fill("House 12, Street 4, Model Town");
    await page.getByLabel("Email (optional)").fill("ayesha@example.com");
    await page.getByLabel("Order notes (optional)").fill("Please call before delivery.");
    await expect(page.getByTestId("checkout-total")).toHaveText("Rs. 6,998");
    const cod = page.getByRole("radio", { name: /Cash on Delivery/ });
    await expect(cod).toBeEnabled();
    await cod.check();
    // Policy links use the store's existing slugs (components/store/links.ts, same as the footer).
    const main = page.getByRole("main");
    for (const href of ["/pages/privacy-policy", "/pages/terms-and-conditions", "/pages/return-exchange-policy"]) {
      await expect(main.locator(`a[href="${href}"]`).first()).toBeVisible();
    }
    expect(await page.evaluate(noOverflow)).toBe(0);

    // 3. Place order → order received ("received", not "confirmed").
    await visibleButton(page, "Place order").click();
    await expect(page).toHaveURL(/\/order-received\/\d+/, { timeout: 15_000 });
    await expect(page.getByRole("heading", { name: "We have received your order" })).toBeVisible();
    const orderNumber = (await page.getByTestId("order-number").innerText()).trim();
    expect(orderNumber).toMatch(/^\d{5,}$/);
    await expect(page.getByRole("banner").getByRole("button", { name: "Bag, empty" })).toBeVisible();
    expect(await page.evaluate(noOverflow)).toBe(0);

    // Stock was reserved on the server.
    expect(await variantStock(admin, f.productId)).toBe(3);

    // The token lives in localStorage zw.recentOrders.
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("zw.recentOrders") ?? "[]") as Array<{ number: string; token: string }>);
    expect(saved[0]?.number).toBe(orderNumber);
    expect(saved[0]?.token.length).toBeGreaterThan(15);

    // 4. My orders → detail.
    await page.getByRole("link", { name: "My orders" }).locator("visible=true").first().click();
    await expect(page).toHaveURL(/\/orders\/recent$/);
    await expect(page.getByRole("heading", { name: "My orders", level: 1 })).toBeVisible();
    const row = page.locator(`[data-testid="recent-order"][data-order-number="${orderNumber}"]`);
    await expect(row).toBeVisible();
    expect(await page.evaluate(noOverflow)).toBe(0);
    await row.click();
    await expect(page).toHaveURL(new RegExp(`/orders/${orderNumber}$`));
    await expect(page.getByRole("heading", { name: `Order #${orderNumber}` })).toBeVisible();
    await expect(page.getByTestId("order-status")).toContainText(/pending/i);
    await expect(page.getByTestId("order-total")).toHaveText("Rs. 6,998");
    await expect(page.getByText(f.productName).first()).toBeVisible();
    const invoiceHref = await page.getByRole("link", { name: "Download invoice" }).getAttribute("href");
    expect(invoiceHref).toContain(`/api/orders/${orderNumber}/invoice.pdf?token=`);
    const pdf = await page.request.get(invoiceHref!);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()["content-type"]).toContain("application/pdf");
    expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
    expect(await page.evaluate(noOverflow)).toBe(0);

    // 5. Cancel with a destructive confirmation → stock restored.
    await visibleButton(page, "Cancel order").click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Yes, cancel order" }).click();
    await expect(page.getByText("Your order has been cancelled.")).toBeVisible();
    await expect(page.getByTestId("order-status")).toContainText("Cancelled");
    await expect(page.getByRole("button", { name: "Cancel order", exact: true })).toHaveCount(0);
    expect(await variantStock(admin, f.productId)).toBe(5);

    // 6. Track from a fresh browser (no localStorage) by number + phone.
    const fresh = await browser.newContext({ viewport: page.viewportSize(), baseURL: testInfo.project.use.baseURL });
    try {
      const other = await fresh.newPage();
      other.on("pageerror", (e) => errors.push(e.message));
      await other.goto(`/orders/${orderNumber}`);
      await other.waitForLoadState("networkidle");
      await expect(other.getByRole("heading", { name: "Order not found" })).toBeVisible();

      await other.goto("/orders/track");
      await other.waitForLoadState("networkidle");
      await expect(other.getByRole("heading", { name: "Track your order" })).toBeVisible();
      // Wrong phone → one generic error, no hints.
      await other.getByLabel("Order number").fill(orderNumber);
      await other.getByLabel("Mobile number").fill(randomPhone());
      await visibleButton(other, "Track order").click();
      await expect(other.getByTestId("track-error")).toBeVisible();
      // Right phone, typed in +92 form.
      await other.getByLabel("Mobile number").fill(`+92${phone.slice(1)}`);
      await visibleButton(other, "Track order").click();
      await expect(other).toHaveURL(new RegExp(`/orders/${orderNumber}$`));
      await expect(other.getByRole("heading", { name: `Order #${orderNumber}` })).toBeVisible();
      await expect(other.getByTestId("order-status")).toContainText("Cancelled");
      expect(await other.evaluate(noOverflow)).toBe(0);
    } finally {
      await fresh.close();
    }

    expect(errors).toEqual([]);
  } finally {
    if (f) await admin.delete(`/api/admin/products/${f.productId}`, { headers: MUTATION_HEADERS }).catch(() => {});
    await admin.dispose();
  }
});

test("COD blocked for a product shows the server reason and disables Place order (D2)", async ({ page, playwright }, testInfo) => {
  test.setTimeout(60_000);
  const admin = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL, storageState: ADMIN_STATE });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let f: Fixture | null = null;
  try {
    f = await seed(admin, testInfo.project.name, 5, { codDisabled: true });
    await page.goto(f.productUrl);
    await page.waitForLoadState("networkidle");
    await visibleButton(page, "Add to bag").click();
    await expect(page.getByTestId("cart-drawer")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("banner").getByRole("button", { name: "Bag, 1 item" })).toBeVisible();
    await page.goto("/checkout");
    await page.waitForLoadState("networkidle");
    const reason = page.getByTestId("cod-reason");
    await expect(reason).toBeVisible();
    await expect(reason).toHaveAttribute("data-reason", "COD_PRODUCT");
    await expect(page.getByRole("radio", { name: /Cash on Delivery/ })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Place order" })).toBeDisabled();
    expect(await page.evaluate(noOverflow)).toBe(0);
    expect(errors).toEqual([]);
  } finally {
    if (f) await admin.delete(`/api/admin/products/${f.productId}`, { headers: MUTATION_HEADERS }).catch(() => {});
    await admin.dispose();
  }
});

import Database from "better-sqlite3";
import { expect, test, type APIRequestContext, type Browser, type Page, type TestInfo } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";

// Phase 8: a Staff member processes orders in /admin (FR-A3.1, FR-A3.2, FR-A3.4, FR-C.1–C.3,
// FR-A4.2 blacklist): pending queue → confirm via WhatsApp → packed → shipped → delivered; another
// order edited then cancelled (stock back); a phone blacklisted from the order and from /admin/blacklist.
// Runs at 375 / 768 / 1280 px. Orders are seeded through the public checkout API.

const MUTATION_HEADERS = { Origin: "http://localhost:3000" };
const STAFF_EMAIL = "qa-orders-staff@zainwear.test";
const STAFF_NAME = "QA Orders Staff";
const STAFF_PASSWORD = "qa-orders-staff-pass-1";
const noOverflow = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;

test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");

// Sign-in, checkout and lookup are rate-limited per IP (NFR-7); every local run shares one IP.
test.beforeAll(() => {
  const db = new Database(`${process.env.DATA_DIR ?? "./.data"}/store.db`);
  try {
    db.pragma("busy_timeout = 5000");
    db.prepare("delete from rate_limits where key like 'auth:%' or key like 'checkout:%' or key like 'lookup:%'").run();
  } finally {
    db.close();
  }
});

async function post<T>(request: APIRequestContext, url: string, data: unknown): Promise<T> {
  const res = await request.post(url, { data, headers: MUTATION_HEADERS });
  if (!res.ok()) throw new Error(`POST ${url} failed (${res.status()}): ${await res.text()}`);
  return (await res.json()) as T;
}

// One shared category for every run: categories with order history can't be deleted.
async function sharedCategory(admin: APIRequestContext): Promise<{ id: number; slug: string }> {
  const find = async () =>
    ((await (await admin.get("/api/admin/categories")).json()).categories as Array<{ id: number; slug: string }>).find((c) => c.slug === "admin-orders-qa");
  const found = await find();
  if (found) return found;
  const res = await admin.post("/api/admin/categories", { data: { name: "Admin Orders QA", slug: "admin-orders-qa" }, headers: MUTATION_HEADERS });
  if (res.ok()) return (await res.json()) as { id: number; slug: string };
  const raced = await find();
  if (!raced) throw new Error(`Could not create the Admin Orders QA category (${res.status()}): ${await res.text()}`);
  return raced;
}

// One shared Staff account, created through the admin users API (password reset each run).
async function ensureStaff(admin: APIRequestContext) {
  const find = async () => ((await (await admin.get("/api/admin/users")).json()).users as Array<{ id: string; email: string }>).find((u) => u.email === STAFF_EMAIL);
  let user = await find();
  if (!user) {
    const res = await admin.post("/api/admin/users", {
      data: { name: STAFF_NAME, email: STAFF_EMAIL, password: STAFF_PASSWORD, role: "staff" },
      headers: MUTATION_HEADERS,
    });
    if (res.ok()) return;
    user = await find();
    if (!user) throw new Error(`Could not create the staff user (${res.status()}): ${await res.text()}`);
  }
}

async function staffPage(browser: Browser, testInfo: TestInfo): Promise<Page> {
  const ctx = await browser.newContext({ ...testInfo.project.use, baseURL: testInfo.project.use.baseURL });
  const page = await ctx.newPage();
  const res = await page.request.post("/api/auth/sign-in/email", { data: { email: STAFF_EMAIL, password: STAFF_PASSWORD }, headers: MUTATION_HEADERS });
  if (!res.ok()) throw new Error(`staff sign-in failed (${res.status()}): ${await res.text()}`);
  return page;
}

interface Fixture {
  productId: number;
  variantId: number;
  sku: string;
  code: string;
}
async function seedProduct(admin: APIRequestContext, testInfo: TestInfo, stock: number): Promise<Fixture> {
  const code = `${testInfo.project.name.replace(/[^a-z0-9]/gi, "").slice(0, 6)}${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`.toLowerCase();
  const category = await sharedCategory(admin);
  const sku = `AOQA-${code.toUpperCase()}`;
  const product = await post<{ id: number; variants: { id: number }[] }>(admin, "/api/admin/products", {
    name: `Admin Orders Tracksuit ${code}`,
    slug: `admin-orders-tracksuit-${code}`,
    categoryId: category.id,
    price: 349_900,
    status: "published",
    variants: [{ sku, stock }],
  });
  return { productId: product.id, variantId: product.variants[0]!.id, sku, code };
}

async function variantStock(admin: APIRequestContext, productId: number): Promise<number> {
  const body = (await (await admin.get(`/api/admin/products/${productId}`)).json()) as { variants?: { stock: number }[]; product?: { variants: { stock: number }[] } };
  return (body.variants ?? body.product!.variants)[0]!.stock;
}

const randomPhone = () => `0300${String(Math.floor(Math.random() * 10_000_000)).padStart(7, "0")}`;

async function placeOrder(request: APIRequestContext, f: Fixture, phone: string, quantity = 1) {
  const raw = (await (await request.get("/api/store/cities")).json()) as { cities: { id: number; name: string }[] };
  const cityId = raw.cities.find((c) => c.name === "Lahore")!.id;
  const placed = await post<{ orderNumber: string }>(request, "/api/checkout/orders", {
    idempotencyKey: crypto.randomUUID(),
    items: [{ variantId: f.variantId, quantity }],
    customerName: `QA Buyer ${f.code}`,
    phone,
    email: "",
    cityId,
    area: "Model Town",
    addressLine: "House 12, Street 4, Model Town",
    paymentMethod: "cod",
  });
  return placed.orderNumber;
}

async function orderId(admin: APIRequestContext, orderNumber: string): Promise<number> {
  const body = (await (await admin.get(`/api/admin/orders?q=${orderNumber}`)).json()) as { orders: { id: number; orderNumber: string }[] };
  return body.orders.find((o) => o.orderNumber === orderNumber)!.id;
}

const isDesktop = (page: Page) => (page.viewportSize()?.width ?? 0) >= 1024;
const visible = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).locator("visible=true").first();

test("staff confirms a pending order via WhatsApp and moves it to delivered (FR-A3.2, FR-C.1)", async ({ browser, playwright }, testInfo) => {
  test.setTimeout(120_000);
  const admin = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL, storageState: ADMIN_STATE });
  await ensureStaff(admin);
  const f = await seedProduct(admin, testInfo, 10);
  const phone = randomPhone();
  const number = await placeOrder(admin, f, phone, 2);
  const id = await orderId(admin, number);
  const page = await staffPage(browser, testInfo);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  // Orders list: searchable by the phone in 03… form; the row/card links to the order.
  await page.goto(`/admin/orders?q=${phone}`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { level: 1, name: "Orders" })).toBeVisible();
  const entry = page.getByTestId(isDesktop(page) ? `order-row-${number}` : `order-card-${number}`);
  await expect(entry).toBeVisible();
  expect(await page.evaluate(noOverflow)).toBe(0);

  // Pending queue: call / WhatsApp links, then confirm via WhatsApp with a note.
  // The queue is oldest first and paged; leftover test orders can push ours past page 1, so search.
  await page.goto(`/admin/orders/pending?q=${phone}`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { level: 1, name: "Pending confirmation" })).toBeVisible();
  const card = page.getByTestId(`pending-card-${number}`);
  await expect(card).toBeVisible();
  const intl = `92${phone.slice(1)}`;
  await expect(card.getByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", new RegExp(`wa\\.me/${intl}`));
  await expect(card.getByRole("link", { name: "Call" })).toHaveAttribute("href", `tel:+${intl}`);
  expect(await page.evaluate(noOverflow)).toBe(0);
  await card.getByRole("button", { name: "Confirm", exact: true }).click();
  await page.getByRole("radio", { name: "WhatsApp" }).click();
  await page.getByLabel("Note").fill("Customer confirmed on WhatsApp");
  await page.getByRole("button", { name: "Confirm order" }).click();
  await expect(card).toHaveCount(0);

  // Detail: packed → shipped → delivered.
  await page.goto(`/admin/orders/${id}`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { level: 1, name: `Order #${number}` })).toBeVisible();
  const status = page.getByTestId("order-status").locator("visible=true").first();
  await expect(status).toHaveText("Confirmed");
  for (const [button, label] of [
    ["Mark as Packed", "Packed"],
    ["Mark as Shipped", "Shipped"],
    ["Mark as Delivered", "Delivered"],
  ] as const) {
    await visible(page, button).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: button, exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(status).toHaveText(label);
  }
  await expect(page.getByRole("button", { name: /^Mark as / })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancel order" })).toHaveCount(0);

  // History: five entries; staff moves carry the staff name, the confirm shows WhatsApp + note.
  const history = page.getByTestId("order-history").locator("visible=true").first();
  await expect(history.getByTestId("history-entry")).toHaveCount(5);
  await expect(history).toContainText(STAFF_NAME);
  await expect(history).toContainText("WhatsApp");
  await expect(history).toContainText("Customer confirmed on WhatsApp");
  await expect(page.getByTestId("customer-stats").locator("visible=true").first()).toBeVisible();
  expect(await page.evaluate(noOverflow)).toBe(0);

  const api = (await (await page.request.get(`/api/admin/orders/${id}`)).json()) as { status: string; paymentStatus: string };
  expect(api).toMatchObject({ status: "delivered", paymentStatus: "paid" });
  expect(errors).toEqual([]);
  await page.context().close();
  await admin.dispose();
});

test("staff edits an order's quantity, then cancels it and stock comes back (FR-A3.4, FR-A3.2)", async ({ browser, playwright }, testInfo) => {
  test.setTimeout(120_000);
  const admin = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL, storageState: ADMIN_STATE });
  await ensureStaff(admin);
  const f = await seedProduct(admin, testInfo, 10);
  const number = await placeOrder(admin, f, randomPhone(), 2);
  const id = await orderId(admin, number);
  expect(await variantStock(admin, f.productId)).toBe(8);
  const page = await staffPage(browser, testInfo);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto(`/admin/orders/${id}`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("link", { name: "Edit order" }).locator("visible=true").first().click();
  await expect(page).toHaveURL(new RegExp(`/admin/orders/${id}/edit$`));
  await expect(page.getByRole("heading", { level: 1, name: `Edit order ${number}` })).toBeVisible();
  await page.waitForLoadState("networkidle");
  const line = page.getByTestId(`edit-line-${f.sku}`).locator("visible=true").first();
  await line.getByRole("button", { name: "Increase quantity" }).click();
  await expect(line.getByLabel("Quantity", { exact: true })).toHaveValue("3");
  await page.getByLabel("Notes").fill("Customer wants one more");
  expect(await page.evaluate(noOverflow)).toBe(0);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/orders/${id}$`));
  await expect(page.getByRole("heading", { level: 1, name: `Order #${number}` })).toBeVisible();
  expect(await variantStock(admin, f.productId)).toBe(7);
  const edited = (await (await page.request.get(`/api/admin/orders/${id}`)).json()) as { grandTotal: number; items: { quantity: number }[] };
  expect(edited.items[0]!.quantity).toBe(3);
  expect(edited.grandTotal).toBe(3 * 349_900);

  // Cancel with a reason (destructive → ConfirmDialog).
  await visible(page, "Cancel order").click();
  const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await expect(dialog.getByText("Cancel this order?")).toBeVisible();
  await dialog.getByLabel("Reason").fill("Customer no longer needs it");
  await dialog.getByRole("button", { name: "Cancel order" }).click();
  await expect(page.getByTestId("order-status").locator("visible=true").first()).toHaveText("Cancelled");
  await expect(page.getByRole("link", { name: "Edit order" })).toHaveCount(0);
  expect(await variantStock(admin, f.productId)).toBe(10);
  expect(errors).toEqual([]);
  await page.context().close();
  await admin.dispose();
});

test("staff blacklists a phone from the order and adds another number; staff cannot remove (FR-A4.2, D2)", async ({ browser, playwright }, testInfo) => {
  test.setTimeout(120_000);
  const admin = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL, storageState: ADMIN_STATE });
  await ensureStaff(admin);
  const f = await seedProduct(admin, testInfo, 10);
  const phone = randomPhone();
  const other = randomPhone();
  const intl = (p: string) => `+92${p.slice(1)}`;
  const number = await placeOrder(admin, f, phone);
  const id = await orderId(admin, number);
  const page = await staffPage(browser, testInfo);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(`/admin/orders/${id}`);
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("blacklisted-badge")).toHaveCount(0);
    await visible(page, "Blacklist this number").click();
    await page.getByLabel("Reason").fill("Refused two parcels");
    await page.getByRole("button", { name: "Add to blacklist" }).click();
    await expect(page.getByTestId("blacklisted-badge").locator("visible=true").first()).toBeVisible();

    // Add another number from the dedicated page.
    await page.goto("/admin/blacklist/new");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { level: 1, name: "Add to blacklist" })).toBeVisible();
    await page.getByLabel("Phone").fill(other);
    await page.getByLabel("Reason").fill("Fake address twice");
    expect(await page.evaluate(noOverflow)).toBe(0);
    await page.getByRole("button", { name: "Add to blacklist" }).click();
    await expect(page).toHaveURL(/\/admin\/blacklist$/);

    const kind = isDesktop(page) ? "row" : "card";
    await expect(page.getByTestId(`blacklist-${kind}-${intl(other)}`)).toBeVisible();
    await page.getByLabel("Search blacklist").fill(phone);
    await page.getByLabel("Search blacklist").press("Enter");
    await expect(page.getByTestId(`blacklist-${kind}-${intl(phone)}`)).toBeVisible();
    await expect(page.getByTestId(`blacklist-${kind}-${intl(other)}`)).toHaveCount(0);
    // Staff sees no Remove and the API refuses it.
    await expect(page.getByRole("button", { name: "Remove" })).toHaveCount(0);
    const del = await page.request.delete(`/api/admin/blacklist/${encodeURIComponent(phone)}`, { headers: MUTATION_HEADERS });
    expect(del.status()).toBe(403);
    expect(await page.evaluate(noOverflow)).toBe(0);
    expect(errors).toEqual([]);
  } finally {
    for (const p of [phone, other]) await admin.delete(`/api/admin/blacklist/${encodeURIComponent(p)}`, { headers: MUTATION_HEADERS });
    await page.context().close();
    await admin.dispose();
  }
});

test("mobile order cards confirm status transitions and lay out Mark as buttons without overlap", async ({ browser, playwright }, testInfo) => {
  test.skip((testInfo.project.use.viewport?.width ?? 0) >= 1024, "Mobile order cards render below lg");
  test.setTimeout(120_000);
  const admin = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL, storageState: ADMIN_STATE });
  await ensureStaff(admin);
  const f = await seedProduct(admin, testInfo, 10);
  const phone = randomPhone();
  const number = await placeOrder(admin, f, phone, 1);
  const id = await orderId(admin, number);
  await post(admin, `/api/admin/orders/${id}/confirm`, { via: "call" });

  const page = await staffPage(browser, testInfo);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(`/admin/orders?q=${phone}`);
    await page.waitForLoadState("networkidle");
    const card = page.getByTestId(`order-card-${number}`);
    await expect(card).toBeVisible();
    await expect(card).toContainText("Confirmed");

    const assertCleanActionLayout = async (buttonName: string) => {
      const actionBtn = card.getByRole("button", { name: buttonName, exact: true });
      const viewLink = card.getByRole("link", { name: "View", exact: true });
      await expect(actionBtn).toBeVisible();
      await expect(viewLink).toBeVisible();
      const cardBox = await card.boundingBox();
      const btnBox = await actionBtn.boundingBox();
      const viewBox = await viewLink.boundingBox();
      expect(cardBox).not.toBeNull();
      expect(btnBox).not.toBeNull();
      expect(viewBox).not.toBeNull();
      expect(btnBox!.height).toBeGreaterThanOrEqual(44);
      expect(btnBox!.x).toBeGreaterThanOrEqual(cardBox!.x - 1);
      expect(btnBox!.x + btnBox!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width + 1);
      const separated =
        btnBox!.x + btnBox!.width <= viewBox!.x + 1 ||
        viewBox!.x + viewBox!.width <= btnBox!.x + 1 ||
        btnBox!.y + btnBox!.height <= viewBox!.y + 1 ||
        viewBox!.y + viewBox!.height <= btnBox!.y + 1;
      expect(separated).toBe(true);
      expect(await page.evaluate(noOverflow)).toBe(0);
    };

    // Confirmed: Cancel in dialog must leave order as Confirmed.
    await assertCleanActionLayout("Mark as Packed");
    await card.getByRole("button", { name: "Mark as Packed", exact: true }).click();
    const cancelDialog = page.getByRole("alertdialog");
    await expect(cancelDialog).toBeVisible();
    await expect(cancelDialog).toContainText(`#${number}`);
    await cancelDialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(cancelDialog).toBeHidden();
    await expect(card).toContainText("Confirmed");

    for (const [buttonName, expectedStatus, nextButton] of [
      ["Mark as Packed", "Packed", "Mark as Shipped"],
      ["Mark as Shipped", "Shipped", "Mark as Delivered"],
      ["Mark as Delivered", "Delivered", null],
    ] as const) {
      await assertCleanActionLayout(buttonName);
      await card.getByRole("button", { name: buttonName, exact: true }).click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: buttonName, exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(card).toContainText(expectedStatus);
      if (nextButton) {
        await expect(card.getByRole("button", { name: nextButton, exact: true })).toBeVisible();
      }
    }

    await expect(card.getByRole("button", { name: /^Mark as / })).toHaveCount(0);
    await expect(card.getByRole("link", { name: "View", exact: true })).toBeVisible();
    expect(await page.evaluate(noOverflow)).toBe(0);
    expect(errors).toEqual([]);
  } finally {
    await page.context().close();
    await admin.dispose();
  }
});

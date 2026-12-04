import { expect, test, type APIRequestContext, type Browser, type Page, type TestInfo } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";
import { assertNoOverflow, randomPkPhone } from "./helpers/assertions";
import { clearRateLimits } from "./helpers/db";
import { apiJson, cleanupCatalogFixture, MUTATION_HEADERS, seedCatalogFixture } from "./helpers/fixtures";

// Phase 16 (FR-R.2–R.5, FR-A3.5, D3, D5): a guest asks to return a delivered COD order (paid on
// delivery, D3); staff approve, mark the parcel received back (stock restored) and refund it.
// A second guest asks for an exchange and staff create the Rs. 0 replacement order.

test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");

// 2×2 PNG for the optional photo.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGMQMgkDIgYIBQAQDgJxg37E2gAAAABJRU5ErkJggg==", "base64");

async function sharedCategory(api: APIRequestContext): Promise<number> {
  const find = async () =>
    (await apiJson<{ categories: Array<{ id: number; slug: string }> }>(api, "GET", "/api/admin/categories")).categories.find((c) => c.slug === "returns-qa");
  const found = await find();
  if (found) return found.id;
  const res = await api.post("/api/admin/categories", { data: { name: "Returns QA", slug: "returns-qa" }, headers: MUTATION_HEADERS });
  if (res.ok()) return ((await res.json()) as { id: number }).id;
  const raced = await find();
  if (!raced) throw new Error(`Could not create the Returns QA category (${res.status()})`);
  return raced.id;
}

/** A delivered COD order placed by a guest; returns its number, token and id. */
async function deliveredOrder(request: APIRequestContext, admin: APIRequestContext, variantId: number) {
  const { cities } = await apiJson<{ cities: { id: number; name: string }[] }>(request, "GET", "/api/store/cities");
  const placed = await apiJson<{ orderNumber: string; token: string }>(request, "POST", "/api/checkout/orders", {
    idempotencyKey: crypto.randomUUID(),
    items: [{ variantId, quantity: 2 }],
    customerName: "Hira Saleem",
    phone: randomPkPhone(),
    email: "",
    cityId: cities.find((c) => c.name === "Lahore")!.id,
    addressLine: "House 5, Street 9, Johar Town",
    paymentMethod: "cod",
  });
  const list = await apiJson<{ orders: Array<{ id: number; orderNumber: string }> }>(admin, "GET", `/api/admin/orders?q=${placed.orderNumber}`);
  const id = list.orders.find((o) => o.orderNumber === placed.orderNumber)!.id;
  await apiJson(admin, "POST", `/api/admin/orders/${id}/confirm`, { via: "call" });
  for (const to of ["shipped", "delivered"]) await apiJson(admin, "POST", `/api/admin/orders/${id}/status`, { to });
  return { ...placed, id };
}

async function asGuest(page: Page, order: { orderNumber: string; token: string }) {
  await page.addInitScript((ref) => {
    window.localStorage.setItem("zw.recentOrders", JSON.stringify([{ number: ref.orderNumber, token: ref.token, placedAt: Date.now() }]));
  }, order);
  await page.goto(`/orders/${order.orderNumber}`);
}

async function adminPage(browser: Browser, testInfo: TestInfo): Promise<Page> {
  const ctx = await browser.newContext({ ...testInfo.project.use, storageState: ADMIN_STATE });
  return ctx.newPage();
}

/** Opens the first request in the list (table row on desktop, card below lg). First dev compile can be slow. */
async function openFirstRequest(staff: Page) {
  await staff.locator('a[href^="/admin/returns/"]:visible').first().click();
  await expect(staff.getByRole("heading", { level: 1, name: /Return request #R\d+/ })).toBeVisible({ timeout: 30_000 });
}

/** The first click can land before hydration on a page's first dev compile: retry until it takes. */
async function approve(staff: Page) {
  await staff.waitForLoadState("networkidle");
  await expect(async () => {
    const button = staff.getByRole("button", { name: "Approve" });
    if (await button.isVisible()) await button.click();
    await expect(staff.getByTestId("return-status")).toHaveText("Approved", { timeout: 8_000 });
  }).toPass({ timeout: 90_000 });
}

async function requestFromOrderPage(page: Page, type: "Return" | "Exchange", reason: string) {
  await page.getByTestId("request-return").click();
  await expect(page.getByRole("heading", { level: 1, name: "Request a return or exchange" })).toBeVisible();
  await expect(page.getByTestId("return-days-left")).toContainText(/7 days left|Last day/);
  await page.getByText(type, { exact: true }).click();
  await page.getByRole("combobox", { name: "Choose a reason" }).click();
  await page.getByRole("option", { name: reason }).click();
  await assertNoOverflow(page);
}

test("guest return → staff approve, received back, refund (FR-R.3–R.5, FR-A3.5, D3)", async ({ page, browser, playwright }, testInfo) => {
  test.setTimeout(150_000);
  clearRateLimits(["checkout:%", "returns:%"]);
  const admin = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL, storageState: ADMIN_STATE });
  const fx = await seedCatalogFixture(admin, `ret${testInfo.project.name.replace(/[^a-z0-9]/gi, "")}`, { categoryId: await sharedCategory(admin) });
  const variantId = fx.product.variants[0]!.id;
  try {
    const order = await deliveredOrder(page.request, admin, variantId);
    const stockOf = async () =>
      (await apiJson<{ variants: Array<{ id: number; stock: number }> }>(admin, "GET", `/api/admin/products/${fx.product.id}`)).variants.find((v) => v.id === variantId)!.stock;
    const before = await stockOf();

    // Customer: ask to return 1 of 2, with a photo.
    await asGuest(page, order);
    await requestFromOrderPage(page, "Return", "Wrong size");
    await expect(page.getByText("Quantity to return")).toBeVisible();
    await page.getByPlaceholder("Tell us more (optional)").fill("Too small, need L");
    await page.locator("#return-photo").setInputFiles({ name: "parcel.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByText("parcel.png")).toBeVisible();
    await page.getByRole("button", { name: "Submit request" }).click();
    await expect(page).toHaveURL(new RegExp(`/orders/${order.orderNumber}$`));
    await expect(page.getByTestId("return-request-status")).toContainText("Return request requested");
    await expect(page.getByTestId("request-return")).toHaveCount(0);

    // Staff: the request is in the Requested tab → approve.
    const staff = await adminPage(browser, testInfo);
    await staff.goto(`/admin/returns?q=${order.orderNumber}`);
    await expect(staff.getByRole("heading", { level: 1, name: "Returns" })).toBeVisible();
    await expect(staff.getByTestId("return-window")).toContainText("7 days");
    await assertNoOverflow(staff);
    await openFirstRequest(staff);
    await expect(staff.getByTestId("return-reason")).toHaveText("Wrong size");
    await expect(staff.getByText("“Too small, need L”")).toBeVisible();
    await expect(staff.getByTestId("return-photo")).toBeVisible();
    await assertNoOverflow(staff);
    await approve(staff);
    await expect(staff.getByTestId("return-decision")).toContainText("Approved by");

    // Received back from the order page → Returned, 1 unit back in stock.
    await staff.getByRole("link", { name: `Open order #${order.orderNumber}` }).click();
    await expect(staff.getByTestId("return-refund-card")).toBeVisible();
    await staff.getByRole("button", { name: "Mark received back" }).click();
    await staff.getByRole("alertdialog").getByRole("button", { name: "Mark received back" }).click();
    await expect(staff.getByTestId("order-status")).toHaveText("Returned");
    expect(await stockOf()).toBe(before + 1);

    // Refund (COD was paid on delivery, D3).
    await staff.getByRole("link", { name: "Refund" }).click();
    await expect(staff.getByRole("heading", { level: 1, name: `Refund order #${order.orderNumber}` })).toBeVisible();
    await assertNoOverflow(staff);
    await staff.getByLabel("Amount (Rs.)").fill("10000000");
    await staff.getByLabel("Reference number").fill("EP-778812");
    await staff.getByRole("button", { name: "Save refund" }).click();
    await expect(staff.getByRole("alert").filter({ hasText: "You can refund up to" })).toBeVisible();
    await staff.getByLabel("Amount (Rs.)").fill("1500");
    await staff.getByRole("button", { name: "Save refund" }).click();
    await expect(staff.getByTestId("order-status")).toHaveText("Refunded");
    await expect(staff.getByTestId("return-refund-card")).toContainText("Refund Rs. 1,500 via Cash · Ref EP-778812");
    await expect(staff.getByRole("button", { name: "Mark received back" })).toHaveCount(0);

    // Customer sees it.
    await page.reload();
    await expect(page.getByTestId("order-status")).toHaveText("Refunded");
    await expect(page.getByTestId("return-request-status")).toContainText("completed");
    await staff.context().close();
  } finally {
    await cleanupCatalogFixture(admin, fx.bag);
  }
});

test("guest exchange → staff create the Rs. 0 replacement order (D5)", async ({ page, browser, playwright }, testInfo) => {
  test.setTimeout(150_000);
  clearRateLimits(["checkout:%", "returns:%"]);
  const admin = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL, storageState: ADMIN_STATE });
  const fx = await seedCatalogFixture(admin, `exc${testInfo.project.name.replace(/[^a-z0-9]/gi, "")}`, { categoryId: await sharedCategory(admin) });
  try {
    const order = await deliveredOrder(page.request, admin, fx.product.variants[0]!.id);
    await asGuest(page, order);
    await requestFromOrderPage(page, "Exchange", "Wrong size");
    await expect(page.getByText("Quantity to exchange")).toBeVisible();
    await page.getByRole("button", { name: "Submit request" }).click();
    await expect(page.getByTestId("return-request-status")).toContainText("Exchange request requested");

    const staff = await adminPage(browser, testInfo);
    await staff.goto(`/admin/returns?q=${order.orderNumber}`);
    await openFirstRequest(staff);
    await expect(staff.getByRole("button", { name: "Create replacement order" })).toBeDisabled();
    await approve(staff);
    await staff.getByRole("link", { name: "Create replacement order" }).click();
    await expect(staff.getByRole("heading", { level: 1, name: "Create replacement order" })).toBeVisible();
    await expect(staff.getByText("Copied from original order")).toBeVisible();
    await staff.getByRole("button", { name: "Create replacement order" }).click();
    await expect(staff.getByText("Add at least one replacement item.")).toBeVisible();
    await staff.getByLabel("Search product or SKU").fill(fx.product.variants[0]!.sku);
    await staff.getByRole("button", { name: /^Add / }).first().click();
    await expect(staff.getByTestId("replacement-count")).toHaveText("1");
    await assertNoOverflow(staff);
    await staff.getByRole("button", { name: "Create replacement order" }).click();

    // Lands on the new order: Rs. 0, pending confirmation, linked back.
    await expect(staff.getByTestId("order-status")).toHaveText("Pending confirmation");
    await expect(staff.getByTestId("return-refund-card")).toContainText(`Replacement for order #${order.orderNumber}`);
    await staff.context().close();
  } finally {
    await cleanupCatalogFixture(admin, fx.bag);
  }
});

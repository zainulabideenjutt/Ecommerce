import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";

// Phase 6: guest cart — add from the product page, header bag count, /cart with server-priced
// totals, stock caps and "Only X left", stock-drop warnings, remove, empty state
// (FR-5.1 guest, FR-5.2, FR-5.4, FR-S.3, NFR-1, NFR-15) at 375 / 768 / 1280 px.

const MUTATION_HEADERS = { Origin: "http://localhost:3000" };
const noOverflow = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;

test.use({ storageState: ADMIN_STATE });
test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");

interface Fixture {
  categoryId: number;
  categorySlug: string;
  productId: number;
  productSlug: string;
  productName: string;
  variantId: number;
}

async function post<T>(request: APIRequestContext, url: string, data: unknown): Promise<T> {
  const res = await request.post(url, { data, headers: MUTATION_HEADERS });
  if (!res.ok()) throw new Error(`POST ${url} failed (${res.status()}): ${await res.text()}`);
  return (await res.json()) as T;
}

// One shared category for every run: a category whose (soft-)deleted products are kept for order
// history can't be deleted, so a fresh category per test would pile up in the admin dropdown.
async function sharedCategory(request: APIRequestContext): Promise<{ id: number; slug: string }> {
  const find = async () => {
    const tree = (await (await request.get("/api/admin/categories")).json()).categories as Array<{ id: number; slug: string }>;
    return tree.find((c) => c.slug === "cart-qa");
  };
  const found = await find();
  if (found) return found;
  const res = await request.post("/api/admin/categories", { data: { name: "Cart QA", slug: "cart-qa" }, headers: MUTATION_HEADERS });
  if (res.ok()) return (await res.json()) as { id: number; slug: string };
  const raced = await find(); // another worker created it first
  if (!raced) throw new Error(`Could not create the Cart QA category (${res.status()}): ${await res.text()}`);
  return raced;
}

async function seed(request: APIRequestContext, projectName: string, stock: number): Promise<Fixture> {
  const code = `${projectName.replace(/[^a-z0-9]/gi, "").slice(0, 6)}${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`.toLowerCase();
  const category = await sharedCategory(request);
  const productName = `Cart Tracksuit ${code}`;
  const product = await post<{ id: number; slug: string; variants: { id: number }[] }>(request, "/api/admin/products", {
    name: productName,
    slug: `cart-tracksuit-${code}`,
    categoryId: category.id,
    price: 349_900,
    status: "published",
    variants: [{ sku: `CART-${code.toUpperCase()}`, stock }],
  });
  return {
    categoryId: category.id,
    categorySlug: category.slug,
    productId: product.id,
    productSlug: product.slug,
    productName,
    variantId: product.variants[0]!.id,
  };
}

async function cleanup(request: APIRequestContext, f: Fixture | null) {
  if (!f) return;
  await request.delete(`/api/admin/products/${f.productId}`, { headers: MUTATION_HEADERS }).catch(() => {});
}

const visibleButton = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).locator("visible=true").first();

test("guest adds to bag, header count updates, /cart caps qty at stock and totals come from the server (FR-5.1, FR-5.2, FR-5.4)", async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let f: Fixture | null = null;
  try {
    f = await seed(request, testInfo.project.name, 3);

    await page.goto(`/${f.categorySlug}/${f.productSlug}`);
    await page.waitForLoadState("networkidle");
    const header = page.getByRole("banner");
    await expect(header.getByRole("button", { name: "Bag, empty" })).toBeVisible();

    await visibleButton(page, "Add to bag").click();
    await expect(page.getByTestId("cart-drawer")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("cart-drawer")).toBeHidden();
    await expect(header.getByRole("button", { name: "Bag, 1 item" })).toBeVisible();
    await expect(page.getByTestId("cart-badge-count")).toHaveText("1");

    // The bag survives a reload (localStorage, FR-5.1 guest).
    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(header.getByRole("button", { name: "Bag, 1 item" })).toBeVisible();

    await header.getByRole("button", { name: "Bag, 1 item" }).click();
    await expect(page.getByTestId("cart-drawer")).toBeVisible();
    await page.getByTestId("cart-drawer").getByRole("link", { name: "View bag" }).click();
    await expect(page).toHaveURL(/\/cart$/);
    await expect(page.getByRole("heading", { name: "Shopping bag" })).toBeVisible();

    const line = page.getByTestId("cart-line");
    await expect(line).toHaveCount(1);
    await expect(line).toContainText(f.productName);
    await expect(page.getByTestId("cart-subtotal")).toHaveText("Rs. 3,499");
    await expect(page.getByTestId("cart-delivery")).toHaveText("Free");
    await expect(page.getByTestId("cart-total")).toHaveText("Rs. 3,499");

    // Raise to stock, then + disables with "Only 3 left".
    const plus = line.getByRole("button", { name: "Increase quantity" });
    await plus.click();
    await expect(page.getByTestId("cart-line-total")).toHaveText("Rs. 6,998");
    await plus.click();
    await expect(page.getByTestId("cart-total")).toHaveText("Rs. 10,497");
    await expect(plus).toBeDisabled();
    await expect(page.getByTestId("cart-line-only-left")).toHaveText("Only 3 left");
    await expect(header.getByRole("button", { name: "Bag, 3 items" })).toBeVisible();

    // Typing above stock is capped too.
    const qty = line.getByRole("spinbutton", { name: "Quantity" });
    await qty.fill("9");
    await expect(qty).toHaveValue("3");

    expect(await page.evaluate(noOverflow)).toBe(0);
    expect(errors).toEqual([]);
  } finally {
    await cleanup(request, f);
  }
});

test("stock drop lowers the bag quantity with a warning; remove leads to the empty state (FR-5.4)", async ({ page, request }, testInfo) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let f: Fixture | null = null;
  try {
    f = await seed(request, testInfo.project.name, 5);
    await page.goto(`/${f.categorySlug}/${f.productSlug}`);
    await page.waitForLoadState("networkidle");

    // Pick 4 on the product page, then Buy now adds them and goes straight to checkout.
    const pdpPlus = page.getByRole("button", { name: "Increase quantity" }).locator("visible=true").first();
    for (let i = 0; i < 3; i++) await pdpPlus.click();
    await visibleButton(page, "Buy now").click();
    await expect(page).toHaveURL(/\/checkout$/);
    await page.goto("/cart");
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("cart-line-total")).toHaveText("Rs. 13,996");

    // Stock drops to 2 behind the customer's back.
    const res = await request.patch(`/api/admin/variants/${f.variantId}/stock`, {
      data: { setTo: 2 },
      headers: MUTATION_HEADERS,
    });
    expect(res.ok(), await res.text()).toBeTruthy();

    await page.reload();
    await page.waitForLoadState("networkidle");
    const warnings = page.getByTestId("cart-warnings");
    await expect(warnings).toBeVisible();
    await expect(warnings).toContainText("Only 2 left");
    await expect(page.getByTestId("cart-line-total")).toHaveText("Rs. 6,998");
    await expect(page.getByRole("banner").getByRole("button", { name: "Bag, 2 items" })).toBeVisible();
    expect(await page.evaluate(noOverflow)).toBe(0);

    await page.getByTestId("cart-line").getByRole("button", { name: `Remove ${f.productName}` }).click();
    await expect(page.getByRole("heading", { name: "Your bag is empty" })).toBeVisible();
    await expect(page.getByRole("banner").getByRole("button", { name: "Bag, empty" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Continue shopping" })).toBeVisible();
    expect(await page.evaluate(noOverflow)).toBe(0);
    expect(errors).toEqual([]);
  } finally {
    await cleanup(request, f);
  }
});

test("empty /cart fits the screen and an unavailable item is removed with a notice", async ({ page, request }, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let f: Fixture | null = null;
  try {
    await page.goto("/cart");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "Your bag is empty" })).toBeVisible();
    expect(await page.evaluate(noOverflow)).toBe(0);

    f = await seed(request, testInfo.project.name, 5);
    await page.goto(`/${f.categorySlug}/${f.productSlug}`);
    await page.waitForLoadState("networkidle");
    await visibleButton(page, "Add to bag").click();
    await expect(page.getByTestId("cart-drawer")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("banner").getByRole("button", { name: "Bag, 1 item" })).toBeVisible();

    await request.delete(`/api/admin/products/${f.productId}`, { headers: MUTATION_HEADERS });
    await page.goto("/cart");
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("cart-warnings")).toContainText("no longer available");
    await expect(page.getByRole("heading", { name: "Your bag is empty" })).toBeVisible();
    await expect(page.getByRole("banner").getByRole("button", { name: "Bag, empty" })).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await cleanup(request, f);
  }
});

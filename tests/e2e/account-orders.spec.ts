import Database from "better-sqlite3";
import { expect, test, type Page } from "@playwright/test";
import { assertMinTapTarget, assertNoOverflow, attachErrorCollectors, randomPkPhone, uniqueSuffix } from "./helpers/assertions";
import { cleanupDbRows, clearRateLimits, findUserIdByEmail } from "./helpers/db";
import { MUTATION_HEADERS } from "./helpers/fixtures";

// My orders: search, status tabs, filters, sort and pages, kept in the address (FR-8.1).

const DAY = 86_400_000;

interface SeedOrder {
  number: string;
  status: string;
  payment: "cod" | "jazzcash" | "easypaisa";
  product: string;
  ageDays: number;
}

/** Order numbers that are not integers, so they never move the store's own number sequence. */
function seedOrders(userId: string, phone: string, rows: SeedOrder[]): void {
  const db = new Database(`${process.env.DATA_DIR ?? "./.data"}/store.db`);
  db.pragma("busy_timeout = 5000");
  db.pragma("foreign_keys = ON");
  try {
    const order = db.prepare(
      `INSERT INTO orders (order_number, user_id, status, payment_method, customer_name, phone, city_name, province,
         address_line, subtotal, grand_total, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'E2E Orders', ?, 'Lahore', 'Punjab', 'House 1, Test Street, Lahore', 250000, 250000, ?, ?)`,
    );
    const item = db.prepare(
      `INSERT INTO order_items (order_id, product_name, sku, unit_price, list_price, qty, line_total)
       VALUES (?, ?, 'E2E-SKU', 250000, 250000, 1, 250000)`,
    );
    db.transaction(() => {
      for (const row of rows) {
        const at = Date.now() - row.ageDays * DAY;
        const { lastInsertRowid } = order.run(row.number, userId, row.status, row.payment, phone, at, at);
        item.run(lastInsertRowid, row.product);
      }
    })();
  } finally {
    db.close();
  }
}

const orderLinks = (page: Page) =>
  page.locator('a[href^="/orders/E2E"]:text-is("View order")').locator("visible=true");

async function expectTotal(page: Page, total: number, desktop: boolean) {
  const text = desktop
    ? `Showing ${Math.min(total, 10)} of ${total} orders`
    : total === 1
      ? "1 order"
      : `${total} orders`;
  await expect(page.getByText(text, { exact: true }).locator("visible=true")).toBeVisible();
}

const param = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);

test.beforeEach(() => clearRateLimits(["auth:%"]));

test("customer searches, filters and pages My orders, and Back restores the list", async ({ browser }, testInfo) => {
  test.setTimeout(90_000);
  const desktop = (testInfo.project.use.viewport?.width ?? 0) >= 1024;
  const suffix = uniqueSuffix(testInfo.project.name);
  const code = `E2E${suffix.slice(-8)}`.toUpperCase();
  const email = `e2e.myorders.${suffix}@zainwear.test`;
  const phone = randomPkPhone();
  const userIds: string[] = [];
  // 12 orders: 9 delivered by COD, 2 shipped by JazzCash, 1 old unconfirmed Easypaisa one.
  const rows: SeedOrder[] = Array.from({ length: 12 }, (_, i) => ({
    number: `${code}-${i + 1}`,
    status: i < 9 ? "delivered" : i < 11 ? "shipped" : "pending_confirmation",
    payment: i < 9 ? "cod" : i < 11 ? "jazzcash" : "easypaisa",
    product: i === 0 ? "Zulu Fleece Tracksuit" : "Plain Tracksuit",
    ageDays: i === 11 ? 400 : i,
  }));

  const ctx = await browser.newContext({ ...testInfo.project.use, storageState: undefined });
  const page = await ctx.newPage();
  const errors = attachErrorCollectors(page);

  try {
    const signUp = await page.request.post("/api/auth/sign-up/email", {
      data: { name: "Orders Customer", email, password: `Orders#${suffix}1`, phoneNumber: randomPkPhone() },
      headers: MUTATION_HEADERS,
    });
    expect(signUp.ok(), await signUp.text()).toBe(true);
    const userId = findUserIdByEmail(email)!;
    userIds.push(userId);
    seedOrders(userId, phone, rows);

    await page.goto("/account/orders");
    await page.waitForLoadState("networkidle");
    const tabs = page.getByRole("group", { name: "Order status" });
    await expect(tabs.getByRole("button", { name: "All (12)" })).toHaveAttribute("aria-pressed", "true");
    await expect(tabs.getByRole("button", { name: "Delivered (9)" })).toBeVisible();
    await expectTotal(page, 12, desktop);
    await expect(orderLinks(page)).toHaveCount(10);
    await assertNoOverflow(page, "/account/orders");

    // Page 2, then a filter goes back to page 1.
    await page.getByRole("button", { name: "Next page" }).locator("visible=true").click();
    await expect(orderLinks(page)).toHaveCount(2);
    expect(param(page, "page")).toBe("2");
    await tabs.getByRole("button", { name: "Shipped (2)" }).click();
    await expect(orderLinks(page)).toHaveCount(2);
    await expectTotal(page, 2, desktop);
    expect(param(page, "status")).toBe("shipped");
    expect(param(page, "page")).toBeNull();
    await tabs.getByRole("button", { name: "All (12)" }).click();

    // Search by product name and by order number.
    const search = page.getByRole("searchbox", { name: "Search your orders" });
    await search.fill("zulu");
    await expect(orderLinks(page)).toHaveCount(1);
    expect(param(page, "q")).toBe("zulu");
    await expect(tabs.getByRole("button", { name: "All (1)" })).toBeVisible();
    await search.fill(`${code}-10`);
    await expect(page.locator(`a[href="/orders/${code}-10"]`).locator("visible=true").first()).toBeVisible();
    await expect(orderLinks(page)).toHaveCount(1);

    // Nothing matches: offer to clear, which is not the "No orders yet" state.
    await search.fill("no-such-product");
    await expect(page.getByRole("heading", { name: "No orders match your filters" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "No orders yet" })).toHaveCount(0);
    await page.getByRole("button", { name: "Clear filters" }).locator("visible=true").last().click();
    await expect(search).toHaveValue("");
    await expectTotal(page, 12, desktop);
    expect(new URL(page.url()).search).toBe("");

    if (desktop) {
      await page.getByRole("combobox", { name: "Payment method" }).click();
      await page.getByRole("option", { name: "JazzCash" }).click();
      await page.getByRole("combobox", { name: "Period" }).click();
      await page.getByRole("option", { name: "Last 30 days" }).click();
    } else {
      const filtersButton = page.getByRole("button", { name: "Filters", exact: true });
      await assertMinTapTarget(filtersButton);
      const sheet = page.getByRole("dialog", { name: "Filters" });
      // The phone's Back button closes the sheet and stays on the page.
      await filtersButton.click();
      await expect(sheet).toBeVisible();
      await page.goBack();
      await expect(sheet).toBeHidden();
      await expect(page).toHaveURL(/\/account\/orders$/);

      await filtersButton.click();
      await sheet.getByRole("radio", { name: "Last 30 days" }).click();
      await sheet.getByRole("radio", { name: "JazzCash" }).click();
      await sheet.getByRole("button", { name: "Apply filters" }).click();
      await expect(sheet).toBeHidden();
      await expect(page.getByRole("button", { name: "Remove filter: Last 30 days" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Filters (2)" })).toBeVisible();
    }
    await expect(orderLinks(page)).toHaveCount(2);
    await expect.poll(() => param(page, "payment")).toBe("jazzcash");
    expect(param(page, "period")).toBe("30d");

    await page.getByRole("combobox", { name: "Sort orders" }).locator("visible=true").click();
    await page.getByRole("option", { name: "Oldest first" }).click();
    await expect(orderLinks(page).first()).toHaveAttribute("href", `/orders/${code}-11`);
    await tabs.getByRole("button", { name: "Shipped (2)" }).click();
    await expect.poll(() => param(page, "status")).toBe("shipped");
    const filtered = page.url();
    await assertNoOverflow(page, "/account/orders filtered");

    // Back from an order returns to the same filtered list.
    await orderLinks(page).first().click();
    await expect(page).toHaveURL(new RegExp(`/orders/${code}-11$`));
    await expect(page.getByRole("heading", { level: 1 })).toContainText(`${code}-11`);
    await page.goBack();
    await expect(page).toHaveURL(filtered);
    await expect(tabs.getByRole("button", { name: "Shipped (2)" })).toHaveAttribute("aria-pressed", "true");
    await expect(orderLinks(page)).toHaveCount(2);
    await expect(orderLinks(page).first()).toHaveAttribute("href", `/orders/${code}-11`);

    // Removing a filter (mobile chip, or the desktop select) keeps the rest.
    if (desktop) {
      await page.getByRole("combobox", { name: "Payment method" }).click();
      await page.getByRole("option", { name: "All methods" }).click();
    } else {
      await page.getByRole("button", { name: "Remove filter: JazzCash" }).click();
    }
    await expect.poll(() => param(page, "payment")).toBeNull();
    expect(param(page, "period")).toBe("30d");
    await page.getByRole("button", { name: desktop ? "Clear filters" : "Clear all", exact: true }).click();
    await expectTotal(page, 12, desktop);
    expect(new URL(page.url()).search).toBe("");

    // Invoice download stays on every row.
    const invoice = page.getByRole("link", { name: `Download invoice #${code}-1`, exact: true }).locator("visible=true");
    await expect(invoice).toHaveAttribute("href", `/api/orders/${code}-1/invoice.pdf`);
    // At 1024px the table fits its box, even with the longest status label (NFR-1).
    if (desktop) {
      await page.setViewportSize({ width: 1024, height: 800 });
      await page.goto("/account/orders?status=pending");
      await page.waitForLoadState("networkidle");
      await expect(orderLinks(page)).toHaveCount(1);
      const hidden = await page.locator("main table").evaluate((el) => el.parentElement!.scrollWidth - el.parentElement!.clientWidth);
      expect(hidden, "orders table is cut off at 1024px").toBe(0);
    }
    errors.assertClean();
  } finally {
    await ctx.close();
    cleanupDbRows({ orderNumbers: rows.map((r) => r.number), userIds });
  }
});

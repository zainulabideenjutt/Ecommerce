import Database from "better-sqlite3";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";

// Phase 9 dashboard (FR-A1.1, FR-A1.2) at 375 / 768 / 1280 px: Admin sees sales + orders,
// Staff sees order cards only and no sales anywhere (FR-A8.1).

const MUTATION_HEADERS = { Origin: "http://localhost:3000" };
const STAFF_EMAIL = "qa-dashboard-staff@zainwear.test";
const STAFF_PASSWORD = "qa-dashboard-staff-pass-1";
const noOverflow = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;

test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");

test.beforeAll(() => {
  const db = new Database(`${process.env.DATA_DIR ?? "./.data"}/store.db`);
  try {
    db.pragma("busy_timeout = 5000");
    db.prepare("delete from rate_limits where key like 'auth:%'").run();
  } finally {
    db.close();
  }
});

async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
}

async function staffPage(browser: Browser, testInfo: TestInfo): Promise<Page> {
  const adminCtx = await browser.newContext({ baseURL: testInfo.project.use.baseURL, storageState: ADMIN_STATE });
  const admin = adminCtx.request;
  const find = async () => ((await (await admin.get("/api/admin/users")).json()).users as Array<{ email: string }>).find((u) => u.email === STAFF_EMAIL);
  if (!(await find())) {
    const res = await admin.post("/api/admin/users", {
      data: { name: "QA Dashboard Staff", email: STAFF_EMAIL, password: STAFF_PASSWORD, role: "staff" },
      headers: MUTATION_HEADERS,
    });
    if (!res.ok() && !(await find())) throw new Error(`Could not create the staff user (${res.status()}): ${await res.text()}`);
  }
  await adminCtx.close();
  const ctx = await browser.newContext({ ...testInfo.project.use, storageState: undefined });
  const page = await ctx.newPage();
  const res = await page.request.post("/api/auth/sign-in/email", { data: { email: STAFF_EMAIL, password: STAFF_PASSWORD }, headers: MUTATION_HEADERS });
  if (!res.ok()) throw new Error(`staff sign-in failed (${res.status()}): ${await res.text()}`);
  return page;
}

test.describe("admin", () => {
  test.use({ storageState: ADMIN_STATE });

  test("admin dashboard shows sales, orders, pending, low stock, chart and latest orders", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await open(page, "/admin");
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
    for (const id of ["dashboard-sales-today", "dashboard-sales-month"]) await expect(page.getByTestId(id)).toContainText(/(Rs\.?|PKR|₨) [\d,]+/);
    for (const id of ["dashboard-orders-today", "dashboard-orders-month", "dashboard-pending", "dashboard-low-stock"]) {
      await expect(page.getByTestId(id)).toContainText(/\d/);
    }
    await expect(page.getByRole("link", { name: "Review pending orders" })).toHaveAttribute("href", "/admin/orders/pending");
    await expect(page.getByRole("link", { name: "View low stock" })).toHaveAttribute("href", /\/admin\/inventory/);
    await expect(page.getByTestId("dashboard-chart")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Sales, last 30 days" })).toBeVisible();

    const api = (await (await page.request.get("/api/admin/dashboard")).json()) as { latestOrders: Array<{ id: number; orderNumber: string }> };
    const latest = page.getByTestId("dashboard-latest-orders");
    await expect(latest.getByRole("heading", { name: "Latest orders" })).toBeVisible();
    if (api.latestOrders.length > 0) {
      const link = latest.getByRole("link", { name: api.latestOrders.at(-1)!.orderNumber }).first();
      await expect(link).toHaveAttribute("href", `/admin/orders/${api.latestOrders.at(-1)!.id}`);
    }
    expect(await page.evaluate(noOverflow)).toBe(0);
    expect(errors).toEqual([]);
  });
});

test("staff dashboard shows order cards only, no sales anywhere (FR-A8.1)", async ({ browser }, testInfo) => {
  test.setTimeout(60_000);
  const page = await staffPage(browser, testInfo);
  try {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await open(page, "/admin");
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
    await expect(page.getByTestId("dashboard-orders-today")).toBeVisible();
    await expect(page.getByTestId("dashboard-pending")).toBeVisible();
    await expect(page.getByTestId("dashboard-sales-today")).toHaveCount(0);
    await expect(page.getByTestId("dashboard-sales-month")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Orders, last 30 days" })).toBeVisible();
    const main = page.getByRole("main");
    await expect(main).not.toContainText(/sales/i);
    // Cards and chart carry no money; order totals in "Latest orders" are order data, not sales.
    for (const id of ["dashboard-orders-today", "dashboard-orders-month", "dashboard-pending", "dashboard-low-stock", "dashboard-chart"]) {
      await expect(page.getByTestId(id)).not.toContainText(/(Rs\.?|PKR|₨) \d/);
    }
    // Admin-only areas aren't offered to Staff.
    await expect(page.getByRole("link", { name: "Store", exact: true })).toHaveCount(0);
    const api = await page.request.get("/api/admin/dashboard");
    expect(((await api.json()) as { sales: unknown }).sales).toBeNull();
    expect((await page.request.get("/api/admin/settings/store")).status()).toBe(403);
    expect(await page.evaluate(noOverflow)).toBe(0);
    expect(errors).toEqual([]);
  } finally {
    await page.context().close();
  }
});

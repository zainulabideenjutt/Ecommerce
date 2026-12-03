import { mkdirSync, rmdirSync, statSync } from "node:fs";
import Database from "better-sqlite3";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";

// Phase 9 settings (FR-A6.1, FR-A6.2, FR-A6.3 partial) at 375 / 768 / 1280 px. The store name and
// currency format are global, so runs take a cross-worker lock and always restore the originals.

const MUTATION_HEADERS = { Origin: "http://localhost:3000" };
const LOCK = "test-results/.settings-e2e-lock";
const noOverflow = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;

test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");
test.use({ storageState: ADMIN_STATE });

test.beforeAll(() => {
  const db = new Database(`${process.env.DATA_DIR ?? "./.data"}/store.db`);
  try {
    db.pragma("busy_timeout = 5000");
    db.prepare("delete from rate_limits where key like 'auth:%'").run();
  } finally {
    db.close();
  }
});

/** mkdir is atomic: one worker at a time changes global settings. Stale locks (>2 min) are taken over. */
async function withLock<T>(fn: () => Promise<T>): Promise<T> {
  mkdirSync("test-results", { recursive: true });
  for (;;) {
    try {
      mkdirSync(LOCK);
      break;
    } catch {
      try {
        if (Date.now() - statSync(LOCK).mtimeMs > 120_000) rmdirSync(LOCK);
      } catch {
        /* released meanwhile */
      }
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  try {
    return await fn();
  } finally {
    rmdirSync(LOCK);
  }
}

async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
}

async function anyProductUrl(request: APIRequestContext): Promise<string> {
  const { items } = (await (await request.get("/api/products?pageSize=1")).json()) as { items: Array<{ slug: string; category: { slug: string } }> };
  if (!items[0]) throw new Error("No published product to check prices on");
  return `/${items[0].category.slug}/${items[0].slug}`;
}

test("admin changes store name and currency format and sees them on the storefront", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await withLock(async () => {
    const original = (await (await page.request.get("/api/admin/settings/store")).json()) as { name: string; currencyFormat: string };
    const name = `Zain Wear QA ${testInfo.project.name.replace(/[^a-z0-9]/gi, "").slice(0, 6)}`;
    try {
      await open(page, "/admin/settings/store");
      await expect(page.getByRole("heading", { level: 1, name: "Store settings" })).toBeVisible();
      expect(await page.evaluate(noOverflow)).toBe(0);
      await expect(page.getByLabel("Store name")).toHaveValue(original.name);
      await page.getByLabel("Store name").fill(name);
      await page.getByRole("radio", { name: "PKR 1,499" }).click();
      await page.getByRole("button", { name: "Save settings" }).click();
      await expect(page.getByText("Settings saved")).toBeVisible();

      const config = (await (await page.request.get("/api/store/config")).json()) as { store: { name: string; currencyFormat: string } };
      expect(config.store).toMatchObject({ name, currencyFormat: "PKR" });

      await open(page, await anyProductUrl(page.request));
      await expect(page.getByRole("banner").getByRole("link", { name: `${name} home` })).toBeVisible();
      await expect(page.getByRole("main")).toContainText(/PKR [\d,]+/);
      await expect(page.getByRole("main")).not.toContainText(/Rs\. [\d,]+/);
      expect(await page.evaluate(noOverflow)).toBe(0);
    } finally {
      const res = await page.request.patch("/api/admin/settings/store", {
        data: { name: original.name, currencyFormat: original.currencyFormat },
        headers: MUTATION_HEADERS,
      });
      expect(res.ok(), await res.text()).toBe(true);
    }
    await open(page, "/");
    await expect(page.getByRole("banner").getByRole("link", { name: `${original.name} home` })).toBeVisible();
  });
  expect(errors).toEqual([]);
});

test("delivery settings page: fields, city search and a per-city COD switch (restored)", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const { cities } = (await (await page.request.get("/api/admin/cities")).json()) as {
    cities: Array<{ id: number; name: string; codEnabled: boolean; isActive: boolean }>;
  };
  // A small city nobody else's tests order to, so other specs aren't affected.
  // Each screen size runs in parallel, so each gets its own city (otherwise they flip the same switch).
  const slot = ["mobile", "tablet", "desktop"].findIndex((n) => testInfo.project.name.startsWith(n));
  const city = cities.filter((c) => c.isActive && !["Lahore", "Karachi", "Islamabad", "Rawalpindi"].includes(c.name)).at(-1 - Math.max(slot, 0))!;
  try {
    await open(page, "/admin/settings/delivery");
    await expect(page.getByRole("heading", { level: 1, name: "Delivery settings" })).toBeVisible();
    // Switch names include their help text ("Charge for delivery Turn off to …").
    for (const label of [/^Charge for delivery/, /^Free delivery above an amount/, /^Cash on delivery(?! in )/]) {
      await expect(page.getByRole("switch", { name: label })).toBeVisible();
    }
    await expect(page.getByLabel("COD max order value (Rs.)")).toBeVisible();
    await expect(page.getByLabel("Open-parcel text")).toBeVisible();
    expect(await page.evaluate(noOverflow)).toBe(0);

    await page.getByLabel("Search cities").fill(city.name);
    const row = page.getByTestId(`city-row-${city.id}`);
    await expect(row).toBeVisible();
    await expect(page.getByTestId(`city-row-${cities.find((c) => c.name === "Lahore")!.id}`)).toBeHidden();
    const sw = row.getByRole("switch", { name: `Cash on delivery in ${city.name}` });
    await expect(sw).toHaveAttribute("aria-checked", String(city.codEnabled));
    await sw.click();
    await expect(sw).toHaveAttribute("aria-checked", String(!city.codEnabled));
    await expect
      .poll(async () => ((await (await page.request.get("/api/admin/cities")).json()) as { cities: typeof cities }).cities.find((c) => c.id === city.id)!.codEnabled)
      .toBe(!city.codEnabled);
    expect(await page.evaluate(noOverflow)).toBe(0);
  } finally {
    await page.request.patch(`/api/admin/cities/${city.id}`, { data: { codEnabled: city.codEnabled }, headers: MUTATION_HEADERS });
  }
});

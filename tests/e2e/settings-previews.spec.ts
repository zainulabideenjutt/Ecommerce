import { expect, test } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";

// Phase 18c: settings tabs swap only their content; Coupons stays inside Settings; the page and
// category editors preview what shoppers and search engines will show. Nothing is saved.

const noOverflow = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;

test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");
test.use({ storageState: ADMIN_STATE });
// The dev server compiles a page on its first visit, which can take longer than the default 5 s.
const SLOW = { timeout: 30_000 };

test("switching settings tabs keeps the header and tabs, and Coupons opens in place", async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/admin/settings/store");
  await page.waitForLoadState("networkidle");
  const tabs = page.getByRole("navigation", { name: "Settings sections" });
  // Marks this exact element: if the tab bar were rebuilt, the mark would be gone.
  await tabs.evaluate((el) => el.setAttribute("data-kept", "yes"));

  for (const [tab, heading, url] of [
    ["Delivery & Cities", "Delivery settings", /\/admin\/settings\/delivery$/],
    ["Coupons", "Coupons", /\/admin\/settings\/coupons$/],
  ] as const) {
    await tabs.getByRole("link", { name: tab }).click();
    await expect(page).toHaveURL(url, SLOW);
    await expect(page.getByRole("heading", { level: 2, name: heading, exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
    await expect(tabs).toHaveAttribute("data-kept", "yes");
    await expect(tabs.getByRole("link", { name: tab })).toHaveAttribute("aria-current", "page");
    expect(await page.evaluate(noOverflow)).toBe(0);
  }

  // Filtering and adding a coupon from here come back to Settings.
  await page.getByRole("link", { name: "Expired" }).click();
  await expect(page).toHaveURL(/\/admin\/settings\/coupons\?status=expired$/, SLOW);
  await page.getByRole("link", { name: /new coupon|add coupon/i }).first().click();
  await expect(page).toHaveURL(/\/admin\/coupons\/new\?from=settings$/, SLOW);
  await page.getByRole("link", { name: "Cancel" }).click();
  await expect(page).toHaveURL(/\/admin\/settings\/coupons$/, SLOW);
  expect(errors).toEqual([]);
});

test("page editor previews the page, its search result and share card while typing", async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/admin/pages/new");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Title", { exact: true }).fill("Preview Check Page");
  await page.getByRole("textbox", { name: "Content" }).fill("Delivery takes two to four days.");

  const preview = page.getByTestId("page-preview");
  await expect(preview).toContainText("Preview Check Page");
  await expect(preview.getByTestId("page-preview-body")).toContainText("Delivery takes two to four days.");
  const search = page.getByTestId("search-preview");
  await expect(search).toContainText("Preview Check Page | Zain Wear");
  await expect(search).toContainText("pages › preview-check-page");

  await page.getByLabel("SEO title").fill("Shipping answers");
  await page.getByLabel("SEO description").fill("How long delivery takes.");
  await expect(search).toContainText("Shipping answers | Zain Wear");
  await expect(search).toContainText("How long delivery takes.");
  await expect(page.getByTestId("share-preview")).toContainText("Shipping answers | Zain Wear");
  await preview.getByRole("button", { name: "Mobile" }).click();
  await expect(preview.getByRole("button", { name: "Mobile" })).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(noOverflow)).toBe(0);

  await page.goto("/admin/categories/new");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Name", { exact: true }).fill("Preview Socks");
  await expect(page.getByTestId("search-preview")).toContainText("Preview Socks | Zain Wear");
  await expect(page.getByTestId("search-preview")).toContainText("preview-socks");
  expect(errors).toEqual([]);
});

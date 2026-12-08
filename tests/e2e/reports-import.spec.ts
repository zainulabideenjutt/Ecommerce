import { rmSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { expect, test, type Page } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";
import { assertNoOverflow, uniqueSuffix } from "./helpers/assertions";
import { apiJson, getHiddenE2ECategoryId, MUTATION_HEADERS } from "./helpers/fixtures";

// Phase 18 at 375 / 768 / 1280: Reports (FR-A7.1) with tabs, range, grouping and CSV/Excel
// export; product CSV import/export (FR-A2.5) through the admin page and the background job.

test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");
test.use({ storageState: ADMIN_STATE });

const DATA_DIR = process.env.DATA_DIR ?? "./.data";

async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
}

test("reports: figures, tabs, month grouping and CSV/Excel export", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await open(page, "/admin/reports");
  await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
  for (const id of ["kpi-net-sales", "kpi-average"]) await expect(page.getByTestId(id)).toContainText(/(Rs\.?|PKR|₨) [\d,]+/);
  for (const id of ["kpi-orders", "kpi-items"]) await expect(page.getByTestId(id)).toContainText(/\d/);
  await expect(page.getByRole("link", { name: "Last 30 days" })).toHaveAttribute("aria-current", "true");
  await assertNoOverflow(page, "reports (sales)");

  // Month grouping keeps the range in the URL.
  await page.getByRole("link", { name: "Month", exact: true }).click();
  await expect(page).toHaveURL(/groupBy=month/);
  await expect(page.getByRole("heading", { name: "Sales by month" })).toBeVisible();

  // A custom range through the form.
  await page.getByLabel("From", { exact: true }).fill("2026-01-01");
  await page.getByLabel("To", { exact: true }).fill("2026-01-31");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/from=2026-01-01&to=2026-01-31/);
  await expect(page.getByTestId("report-panel")).toBeVisible();

  for (const [tab, heading] of [
    ["Top products", "Top products"],
    ["By city", "By city"],
    ["By payment method", "By payment method"],
  ] as const) {
    await page.getByRole("navigation", { name: "Report" }).getByRole("link", { name: tab }).click();
    await expect(page.getByRole("navigation", { name: "Report" }).getByRole("link", { name: tab })).toHaveAttribute("aria-current", "page");
    await expect(page.getByTestId("report-panel").getByRole("heading", { name: heading })).toBeVisible();
    await assertNoOverflow(page, `reports (${tab})`);
  }

  // Both export buttons give real files for the current tab and range.
  const csvHref = await page.getByTestId("export-csv").getAttribute("href");
  expect(csvHref).toContain("/api/admin/reports/by-payment-method?");
  const csv = await page.request.get(csvHref!);
  expect(csv.status()).toBe(200);
  expect(await csv.text()).toContain("Payment method,Orders,Net sales (Rs.),Share (%)");
  const xlsx = await page.request.get((await page.getByTestId("export-xlsx").getAttribute("href"))!);
  expect(xlsx.headers()["content-type"]).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  expect([...(await xlsx.body()).subarray(0, 2)]).toEqual([0x50, 0x4b]);

  expect(errors).toEqual([]);
});

test("product CSV import: upload, background job, counts, error list; export lists the products", async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const admin = page.request;
  await getHiddenE2ECategoryId(admin); // the hidden shared "e2e-tests" category
  const tag = uniqueSuffix(testInfo.project.name).toUpperCase();
  const slug = `csv-import-${tag.toLowerCase()}`;
  const fileName = `import-${tag.toLowerCase()}.csv`;
  const csv = [
    "sku,product_slug,name,category,status,price,stock,options",
    `CSV-${tag}-M,${slug},CSV Import Tracksuit ${tag},e2e-tests,draft,4999,6,Size: M`,
    `CSV-${tag}-L,${slug},CSV Import Tracksuit ${tag},e2e-tests,draft,4999,3,Size: L`,
    `CSV-${tag}-X,${slug}-bad,Bad Row ${tag},no-such-category,draft,10,1,`,
  ].join("\n");

  let productId: number | null = null;
  try {
    await open(page, "/admin/products");
    await page.getByTestId("products-import").click();
    await expect(page.getByRole("heading", { level: 1, name: "Import products" })).toBeVisible();
    await assertNoOverflow(page, "import page");

    await page.getByTestId("import-file").setInputFiles({ name: fileName, mimeType: "text/csv", buffer: Buffer.from(csv) });
    await expect(page.getByTestId("import-file-name")).toHaveText(fileName);
    await page.getByTestId("import-start").click();

    // The job runs in the background; the page refreshes itself until it's done.
    const row = page.locator("[data-testid=recent-imports] li, [data-testid=recent-imports] tr").filter({ hasText: fileName }).locator("visible=true").first();
    await expect(row).toContainText("Done", { timeout: 30_000 });
    await expect(row).toContainText(/2/); // created
    // Other viewports import at the same time, so "Errors in the last import" may show theirs:
    // check this file's own error report instead.
    const reportLink = row.getByRole("link", { name: "Download error report" });
    await expect(reportLink).toBeVisible();
    const report = await (await admin.get((await reportLink.getAttribute("href"))!)).text();
    expect(report).toContain(`CSV-${tag}-X,"Category 'no-such-category' doesn't exist.`);
    await expect(page.getByTestId("last-errors")).toContainText("doesn't exist.");
    await assertNoOverflow(page, "import page with results");

    const list = await apiJson<{ items: Array<{ id: number; slug: string; totalStock: number }> }>(admin, "GET", `/api/admin/products?q=${encodeURIComponent(`CSV Import Tracksuit ${tag}`)}`);
    const created = list.items.find((p) => p.slug === slug);
    expect(created?.totalStock).toBe(9);
    productId = created!.id;

    const exported = await admin.get("/api/admin/products/export.csv");
    expect(exported.status()).toBe(200);
    const text = await exported.text();
    expect(text).toContain(`CSV-${tag}-M,${slug},CSV Import Tracksuit ${tag},e2e-tests,,draft`); // no brand
    expect(errors).toEqual([]);
  } finally {
    // Leave the store as it was: the product, the import history row and the stored file.
    if (productId) await admin.delete(`/api/admin/products/${productId}`, { headers: MUTATION_HEADERS });
    const db = new Database(path.join(DATA_DIR, "store.db"));
    try {
      db.pragma("busy_timeout = 5000");
      const rows = db.prepare("select id, storage_key as key from product_imports where file_name = ?").all(fileName) as Array<{ id: number; key: string }>;
      for (const r of rows) {
        rmSync(path.join(process.env.UPLOADS_DIR ?? path.join(DATA_DIR, "uploads"), r.key), { force: true });
        db.prepare("delete from product_imports where id = ?").run(r.id);
      }
    } finally {
      db.close();
    }
  }
});

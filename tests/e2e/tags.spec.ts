import { expect, test } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";

// Stage 1 audit gap: admin can add, rename and delete tags from /admin/tags (FR-A2.6).
const noOverflow = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;

test.use({ storageState: ADMIN_STATE });
test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");

test("admin adds, renames and deletes a tag", async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const code = `${testInfo.project.name.replace(/[^a-z0-9]/gi, "").slice(0, 6)}${Date.now().toString(36).slice(-5)}`.toLowerCase();
  const name = `qtag${code}`;
  const renamed = `qtagr${code}`;

  await page.goto("/admin/tags");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { level: 1, name: "Tags" })).toBeVisible();

  // The list is paged, so narrow it to this run's tag first. Both names contain the code.
  const rows = page.getByTestId(`tag-row-${name}`).filter({ visible: true });

  // Fill and press Add until the tag shows (the first click can land before hydration in dev).
  await expect(async () => {
    if (await page.getByText("A tag with this name already exists.").isVisible()) {
      await page.reload();
      await page.waitForLoadState("networkidle");
    } else {
      await page.getByLabel("New tag name").fill(name);
      await page.getByRole("button", { name: "Add tag" }).click();
    }
    await page.getByRole("searchbox", { name: "Search tags" }).fill(code, { timeout: 3000 });
    await expect(rows).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 20_000 });
  await expect(rows).toContainText("0 products");

  await rows.getByRole("button", { name: `Rename ${name}` }).click();
  await page.getByLabel("Name", { exact: true }).fill(renamed);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(rows).toContainText(renamed);

  // Unused filter keeps it, In use hides it.
  await page.getByRole("radio", { name: "In use" }).click();
  await expect(page.getByText("No tags match")).toBeVisible();
  await expect(page).toHaveURL(/show=used/);
  await page.getByRole("radio", { name: "Unused" }).click();

  await rows.getByRole("button", { name: `Delete ${renamed}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete tag" }).click();
  await expect(page.getByTestId(`tag-row-${name}`)).toHaveCount(0);
  expect(await page.evaluate(noOverflow)).toBe(0);
  expect(errors).toEqual([]);
});

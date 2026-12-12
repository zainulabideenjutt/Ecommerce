import { expect, test, type Locator } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";

// The "yes, delete" button in a confirmation dialog must stay readable in both themes (NFR-1).
// In dark mode it once showed near-black text on a faint red tint. Nothing is deleted here.

test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");
test.use({ storageState: ADMIN_STATE });

/** WCAG contrast ratio between an element's text and its own (opaque) background. */
const contrast = (button: Locator) =>
  button.evaluate((el) => {
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const rgba = (css: string) => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = css;
      canvas.fillRect(0, 0, 1, 1);
      return Array.from(canvas.getImageData(0, 0, 1, 1).data);
    };
    const style = getComputedStyle(el);
    const bg = rgba(style.backgroundColor);
    if (bg[3] !== 255) return 0; // a see-through "solid" button is the bug itself
    const luminance = (c: number[]) => {
      const [r, g, b] = c.slice(0, 3).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [light, dark] = [luminance(rgba(style.color)), luminance(bg)].sort((a, b) => b - a);
    return (light + 0.05) / (dark + 0.05);
  });

for (const theme of ["light", "dark"] as const) {
  test(`delete product confirmation button is readable in ${theme} mode`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
    // The oldest product of the page: the newest ones belong to specs running in parallel, which delete them.
    const { items } = (await (await page.request.get("/api/products?limit=24")).json()) as { items: Array<{ id: number }> };
    expect(items.length, "a product to open").toBeGreaterThan(0);
    await page.goto(`/admin/products/${Math.min(...items.map((p) => p.id))}`);
    await page.waitForLoadState("networkidle");

    await page.getByRole("button", { name: "Delete", exact: true }).click();
    const dialog = page.getByRole("alertdialog");
    const confirm = dialog.getByRole("button", { name: "Delete product" });
    await expect(confirm).toBeVisible();
    await expect.poll(() => contrast(confirm)).toBeGreaterThanOrEqual(4.5);

    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
  });
}

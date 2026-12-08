import Database from "better-sqlite3";
import { expect, test, type Page } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";

// FR-A8.3: the admin sets a staff member's access on the Team pages (Stitch "Admin Add Team
// Member" / "Admin Edit Team Member" / "Admin Team"), and the staff member sees only that.

const MUTATION_HEADERS = { Origin: "http://localhost:3000" };
const STAFF_PASSWORD = "qa-perm-staff-pass-1";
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

test.describe("team permissions", () => {
  test.use({ storageState: ADMIN_STATE });

  test("admin adds staff with custom access, edits it, and the staff member sees only that", async ({ page, browser, viewport }, testInfo) => {
    test.setTimeout(90_000);
    const email = `qa-perm-${testInfo.project.name}@zainwear.test`;
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    // Leftover from an earlier run.
    const users = ((await (await page.request.get("/api/admin/users")).json()).users as Array<{ id: string; email: string }>);
    const old = users.find((u) => u.email === email);
    if (old) await page.request.delete(`/api/admin/users/${old.id}`, { headers: MUTATION_HEADERS });

    let createdId: string | undefined;
    try {
      // Add: the defaults are ticked; untick Returns & refunds, tick Coupons.
      await open(page, "/admin/users/new");
      const card = page.getByTestId("permissions-card");
      await expect(card.getByRole("heading", { name: "Access & permissions" })).toBeVisible();
      await expect(page.getByTestId("permissions-summary")).toHaveText(/^Default access · 9 of \d+$/);
      await expect(page.getByRole("checkbox", { name: /View orders/ })).toBeChecked();
      await expect(page.getByRole("checkbox", { name: /Coupons/ })).not.toBeChecked();
      await page.getByRole("checkbox", { name: "Select all Returns & refunds permissions" }).click();
      await page.getByRole("checkbox", { name: /^Coupons/ }).click();
      await expect(page.getByTestId("permissions-summary")).toHaveText(/^Custom · 8 of \d+$/);
      await expect(page.getByTestId("perm-group-admin-only")).toContainText("Settings, Reports, Team, Activity log");
      expect(await page.evaluate(noOverflow)).toBe(0);

      await page.getByLabel("Full name").fill("QA Permissions Staff");
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Temporary password").fill(STAFF_PASSWORD);
      await page.getByRole("button", { name: "Add team member" }).click();
      await expect(page).toHaveURL(/\/admin\/users$/);

      // Team list shows the custom access.
      const row = (viewport?.width ?? 0) >= 1024 ? page.getByRole("row").filter({ hasText: email }) : page.getByRole("listitem").filter({ hasText: email });
      await expect(row).toContainText("Custom · 8 permissions");
      await expect(page.getByText("Settings, Reports, Team and Activity log are always admin only.")).toBeVisible();
      expect(await page.evaluate(noOverflow)).toBe(0);

      const listed = ((await (await page.request.get("/api/admin/users")).json()).users as Array<{ id: string; email: string; permissions: string[] }>);
      const created = listed.find((u) => u.email === email)!;
      createdId = created.id;
      expect(created.permissions).toContain("marketing.coupons");
      expect(created.permissions).not.toContain("returns.manage");

      // Staff member: Coupons in the menu, Returns gone and blocked.
      const ctx = await browser.newContext({ ...testInfo.project.use, storageState: undefined });
      const staff = await ctx.newPage();
      const signIn = await staff.request.post("/api/auth/sign-in/email", { data: { email, password: STAFF_PASSWORD }, headers: MUTATION_HEADERS });
      expect(signIn.ok()).toBe(true);
      await open(staff, "/admin");
      if ((viewport?.width ?? 0) < 768) await staff.getByRole("button", { name: "Toggle admin menu" }).click();
      const nav = staff.getByRole("navigation", { name: "Admin" });
      await expect(nav.getByRole("link", { name: "Coupons" })).toBeVisible();
      await expect(nav.getByRole("link", { name: "Returns" })).toHaveCount(0);
      await open(staff, "/admin/returns");
      await expect(staff.getByRole("heading", { name: "You don't have access to this page" })).toBeVisible();

      // Edit: take Coupons back; it applies on the staff member's next request.
      await open(page, `/admin/users/${created.id}`);
      await expect(page.getByTestId("permissions-summary")).toHaveText(/^Custom · 8 of \d+$/);
      await page.getByRole("checkbox", { name: /^Coupons/ }).click();
      await page.getByRole("button", { name: "Save changes" }).click();
      await expect(page).toHaveURL(/\/admin\/users$/);
      expect((await staff.request.get("/api/admin/coupons")).status()).toBe(403);
      await open(staff, "/admin/coupons");
      await expect(staff.getByRole("heading", { name: "You don't have access to this page" })).toBeVisible();
      await ctx.close();

      // Reset to defaults on the edit page.
      await open(page, `/admin/users/${created.id}`);
      await page.getByRole("button", { name: "Reset to defaults" }).click();
      await expect(page.getByTestId("permissions-summary")).toHaveText(/^Default access · 9 of \d+$/);
      expect(errors).toEqual([]);
    } finally {
      if (createdId) await page.request.delete(`/api/admin/users/${createdId}`, { headers: MUTATION_HEADERS });
    }
  });
});

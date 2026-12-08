import Database from "better-sqlite3";
import { expect, test, type Page } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";

// FR-A8.4: team members change their own details on /admin/profile (Stitch "Admin My Profile",
// "Mobile Admin My Profile (Staff)"); the store's account pages point them there (Stitch
// "Customer Account Profile (Signed in as Admin)").

const MUTATION_HEADERS = { Origin: "http://localhost:3000" };
const STAFF_PASSWORD = "qa-profile-staff-pass-1";
const NEW_PASSWORD = "qa-profile-staff-pass-2";
const noOverflow = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;

test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");

test.beforeAll(() => {
  const db = new Database(`${process.env.DATA_DIR ?? "./.data"}/store.db`);
  try {
    db.pragma("busy_timeout = 5000");
    db.prepare("delete from rate_limits where key like 'auth:%' or key like 'profile-%'").run();
  } finally {
    db.close();
  }
});

async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
}

test.describe("my profile", () => {
  test.use({ storageState: ADMIN_STATE });

  test("admin: name, email and password cards; avatar links here; store account shows the admin banner", async ({ page }, testInfo) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const me = await (await page.request.get("/api/admin/profile")).json();

    await open(page, "/admin/orders");
    await page.getByRole("link", { name: "My profile" }).filter({ visible: true }).first().click();
    await expect(page).toHaveURL(/\/admin\/profile$/);
    await expect(page.getByRole("heading", { level: 1, name: me.name })).toBeVisible();
    await expect(page.getByText("Full access")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Sign-in email" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Security" })).toBeVisible();
    expect(await page.evaluate(noOverflow)).toBe(0);

    // Name: save a new one, then put it back (one screen size only: all sizes share this admin).
    if (testInfo.project.name === "desktop-1280") {
      try {
        await page.getByLabel("Full name").fill(`${me.name} QA`);
        await page.getByRole("button", { name: "Save name" }).click();
        await expect(page.getByText("Name updated")).toBeVisible();
        await expect(page.getByRole("heading", { level: 1, name: `${me.name} QA` })).toBeVisible();
      } finally {
        await page.request.patch("/api/admin/profile", { data: { name: me.name }, headers: MUTATION_HEADERS });
      }
    }

    // Email: the current password is checked before anything changes.
    const emailForm = page.getByRole("form", { name: "Sign-in email" });
    await emailForm.getByLabel("New email").fill("qa-not-applied@zainwear.test");
    await emailForm.getByLabel("Current password").fill("definitely-not-the-password");
    await emailForm.getByRole("button", { name: "Change email" }).click();
    await expect(emailForm.getByText("Your current password is incorrect.")).toBeVisible();
    expect((await (await page.request.get("/api/admin/profile")).json()).email).toBe(me.email);

    // Password: confirm must match (checked before calling the server).
    const pwForm = page.getByRole("form", { name: "Password" });
    await pwForm.getByLabel("Current password").fill("anything-here");
    await pwForm.getByLabel("New password", { exact: true }).fill("a-new-password-1");
    await pwForm.getByLabel("Confirm new password").fill("a-new-password-2");
    await pwForm.getByRole("button", { name: "Change password" }).click();
    await expect(pwForm.getByText("Passwords don't match")).toBeVisible();

    // Store account: banner + read-only card, no edit forms.
    await open(page, "/account/profile");
    await expect(page.getByTestId("team-account-banner")).toContainText("You're signed in as Admin");
    await expect(page.getByTestId("team-profile-card")).toContainText(me.email);
    await expect(page.getByLabel("Current password")).toHaveCount(0);
    expect(await page.evaluate(noOverflow)).toBe(0);
    await page.getByRole("link", { name: "Open my admin profile" }).click();
    await expect(page).toHaveURL(/\/admin\/profile$/);
    expect(errors).toEqual([]);
  });

  test("staff: name and email read-only, access listed, password change works; store account points to the panel", async ({ page, browser }, testInfo) => {
    test.setTimeout(90_000);
    const email = `qa-profile-${testInfo.project.name}@zainwear.test`;
    const users = (await (await page.request.get("/api/admin/users")).json()).users as Array<{ id: string; email: string }>;
    const old = users.find((u) => u.email === email);
    if (old) await page.request.delete(`/api/admin/users/${old.id}`, { headers: MUTATION_HEADERS });

    const created = await page.request.post("/api/admin/users", {
      data: { name: "QA Profile Staff", email, password: STAFF_PASSWORD, role: "staff" },
      headers: MUTATION_HEADERS,
    });
    expect(created.ok()).toBe(true);
    const listed = (await (await page.request.get("/api/admin/users")).json()).users as Array<{ id: string; email: string }>;
    const createdId = listed.find((u) => u.email === email)?.id;

    const ctx = await browser.newContext({ ...testInfo.project.use, storageState: undefined });
    try {
      const staff = await ctx.newPage();
      const errors: string[] = [];
      staff.on("pageerror", (e) => errors.push(e.message));
      expect((await staff.request.post("/api/auth/sign-in/email", { data: { email, password: STAFF_PASSWORD }, headers: MUTATION_HEADERS })).ok()).toBe(true);

      await open(staff, "/admin/profile");
      await expect(staff.getByRole("heading", { level: 1, name: "QA Profile Staff" })).toBeVisible();
      await expect(staff.getByText("Your name and email are managed by your store admin.")).toBeVisible();
      await expect(staff.getByLabel("Full name")).toHaveCount(0);
      await expect(staff.getByRole("heading", { name: "Sign-in email" })).toHaveCount(0);
      await expect(staff.getByRole("list", { name: "Your access" })).toContainText("Orders — view orders");
      expect(await staff.evaluate(noOverflow)).toBe(0);

      const pwForm = staff.getByRole("form", { name: "Password" });
      await pwForm.getByLabel("Current password").fill("wrong-password-here");
      await pwForm.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
      await pwForm.getByLabel("Confirm new password").fill(NEW_PASSWORD);
      await pwForm.getByRole("button", { name: "Change password" }).click();
      await expect(pwForm.getByText("Your current password is incorrect.")).toBeVisible();
      await pwForm.getByLabel("Current password").fill(STAFF_PASSWORD);
      await pwForm.getByRole("button", { name: "Change password" }).click();
      await expect(staff.getByText("Password changed")).toBeVisible();
      await expect(pwForm.getByLabel("Current password")).toHaveValue("");

      // The store account tells them they're staff and links to the panel.
      await open(staff, "/account/profile");
      await expect(staff.getByTestId("team-account-banner")).toContainText("You're signed in as Staff");
      expect(await staff.evaluate(noOverflow)).toBe(0);
      await staff.getByRole("link", { name: "Go to admin panel" }).click();
      await expect(staff).toHaveURL(/\/admin/);
      expect(errors).toEqual([]);

      // The new password signs in.
      const fresh = await browser.newContext({ ...testInfo.project.use, storageState: undefined });
      const res = await fresh.request.post("/api/auth/sign-in/email", { data: { email, password: NEW_PASSWORD }, headers: MUTATION_HEADERS });
      expect(res.ok()).toBe(true);
      await fresh.close();
    } finally {
      await ctx.close();
      if (createdId) await page.request.delete(`/api/admin/users/${createdId}`, { headers: MUTATION_HEADERS });
    }
  });
});

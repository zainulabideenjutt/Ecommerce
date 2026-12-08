import { expect, test } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";
import {
  assertNoOverflow,
  attachErrorCollectors,
  randomPkPhone,
  toPlus92,
  uniqueSuffix,
  visibleButton,
} from "./helpers/assertions";
import {
  cleanupDbRows,
  clearRateLimits,
  findUserIdByEmail,
  readLatestPasswordResetUrl,
  readLatestWhatsAppOtp,
} from "./helpers/db";
import {
  MUTATION_HEADERS,
  cleanupCatalogFixture,
  createEmptyCleanupBag,
  seedCatalogFixture,
} from "./helpers/fixtures";

test.skip(
  !process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD,
  "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env",
);

test.beforeEach(() => {
  clearRateLimits(["auth:%", "phone-otp%"]);
});

test.describe("Customer Auth, WhatsApp OTP, Account Panel & Wishlist (Tiers 1–3)", () => {
  test("customer registers (+92, zero SMS copy) and verifies WhatsApp OTP via jobs queue (Tiers 1–2)", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    const suffix = uniqueSuffix(testInfo.project.name);
    const email = `e2e.reg.${suffix}@zainwear.test`;
    const password = `ZainPass#${suffix}1`;
    const localPhone = randomPkPhone();
    const plus92Phone = toPlus92(localPhone);
    const userIds: string[] = [];

    const ctx = await browser.newContext({ ...testInfo.project.use, storageState: undefined });
    const page = await ctx.newPage();
    const errors = attachErrorCollectors(page, {
      allowStatus: (res) => res.url().includes("/api/auth/") && res.status() === 400,
    });

    try {
      await page.goto("/account/register");
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("heading", { level: 1, name: /Create your Zain Wear account/i })).toBeVisible();
      // D7 compliance: WhatsApp only, zero SMS mentions
      await expect(page.locator("body")).not.toContainText(/\bSMS\b/);

      await page.getByLabel("Full name").fill("Hamza Malik");
      await page.getByLabel("Email address").fill(email);
      await page.getByLabel("Pakistani mobile number").fill("0211234567");
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByLabel("Confirm password").fill(password);
      await page.getByRole("button", { name: "Create account", exact: true }).click();
      await expect(page.getByText(/valid Pakistani mobile number/i)).toBeVisible();

      await page.getByLabel("Pakistani mobile number").fill(localPhone);
      const otpStart = Date.now() - 1000;
      await page.getByRole("button", { name: "Create account", exact: true }).click();
      await expect(page).toHaveURL(/\/account\/verify-phone/, { timeout: 15_000 });
      await page.waitForLoadState("networkidle");

      const userId = findUserIdByEmail(email);
      if (userId) userIds.push(userId);

      await expect(page.getByRole("heading", { name: /Verify your WhatsApp number/i })).toBeVisible();
      await expect(page.locator("body")).not.toContainText(/\bSMS\b/);

      // Only trigger the phone-entry send step if auto-send did not already advance to OTP entry
      const verifyNowBtn = page.getByRole("button", { name: "Verify on WhatsApp" });
      if (await verifyNowBtn.isVisible()) {
        await verifyNowBtn.click();
      }
      const code = await readLatestWhatsAppOtp(plus92Phone, 10_000, otpStart);

      // Tier 2: Wrong OTP shows error
      const wrongCode = code === "000000" ? "111111" : "000000";
      await expect(page.getByLabel("Verification code digit 1")).toBeVisible();
      for (let i = 0; i < 6; i++) {
        await page.getByLabel(`Verification code digit ${i + 1}`).fill(wrongCode[i]!);
      }
      await page.getByRole("button", { name: "Verify number" }).click();
      await expect(page.getByText(/invalid or has expired/i)).toBeVisible();

      // Enter real OTP from jobs queue
      for (let i = 0; i < 6; i++) {
        await page.getByLabel(`Verification code digit ${i + 1}`).fill(code[i]!);
      }
      await page.getByRole("button", { name: "Verify number" }).click();
      await expect(page).toHaveURL(/\/account$/, { timeout: 15_000 });
      await expect(page.getByText(/· Verified|Verified/).first()).toBeVisible();

      await assertNoOverflow(page, "/account verified");
      errors.assertClean();
    } finally {
      await ctx.close();
      cleanupDbRows({ userIds });
    }
  });

  test("unauthenticated /account/* redirects, invalid login error & forgot-password reset flow (Tiers 1–2)", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    const suffix = uniqueSuffix(testInfo.project.name);
    const email = `e2e.reset.${suffix}@zainwear.test`;
    const oldPassword = `OldPass#${suffix}1`;
    const newPassword = `NewPass#${suffix}2`;
    const userIds: string[] = [];

    const ctx = await browser.newContext({ ...testInfo.project.use, storageState: undefined });
    const page = await ctx.newPage();
    const errors = attachErrorCollectors(page, {
      allowStatus: (res) => res.url().includes("/api/auth/sign-in") && res.status() === 401,
    });

    try {
      for (const protectedPath of ["/account", "/account/orders", "/account/addresses"]) {
        await page.goto(protectedPath);
        await expect(page).toHaveURL(/\/account\/login/);
      }
      // Let the login page finish its session check first, or it can see the API sign-up below and start a
      // cart merge that lands after the sign-out (401).
      await page.waitForLoadState("networkidle");

      const signUpRes = await page.request.post("/api/auth/sign-up/email", {
        data: { name: "Nadia Hussain", email, password: oldPassword },
        headers: MUTATION_HEADERS,
      });
      expect(signUpRes.ok()).toBe(true);
      const userId = findUserIdByEmail(email);
      if (userId) userIds.push(userId);
      await page.request.post("/api/auth/sign-out", { headers: MUTATION_HEADERS });

      // Wrong password error
      await page.goto("/account/login");
      await page.waitForLoadState("networkidle");
      await page.getByLabel("Email address").fill(email);
      await page.getByLabel("Password", { exact: true }).fill("WrongPassword123!");
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page.getByText(/Invalid email or password/i)).toBeVisible();

      // Forgot password flow via jobs table
      await page.getByRole("link", { name: "Forgot password?" }).click();
      await expect(page).toHaveURL(/\/account\/forgot-password/);
      const resetStart = Date.now() - 1000;
      await page.getByLabel("Email address").fill(email);
      await page.getByRole("button", { name: "Send reset instructions" }).click();

      const resetUrl = await readLatestPasswordResetUrl(email, 10_000, resetStart);
      await page.goto(resetUrl);
      await page.waitForLoadState("networkidle");
      await page.getByLabel("New password").fill(newPassword);
      await page.getByLabel("Confirm password").fill(newPassword);
      await page.getByRole("button", { name: "Reset password" }).click();
      await expect(page.getByText(/password has been updated/i).first()).toBeVisible();

      // Sign in with updated password
      await page.goto("/account/login");
      await page.getByLabel("Email address").fill(email);
      await page.getByLabel("Password", { exact: true }).fill(newPassword);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page).toHaveURL(/\/account$/, { timeout: 15_000 });
      await expect(page.getByText(/Welcome back, Nadia Hussain/i)).toBeVisible();

      await assertNoOverflow(page, "/account after reset");
      errors.assertClean();
    } finally {
      await ctx.close();
      cleanupDbRows({ userIds });
    }
  });

  test("customer dashboard, empty states, Pakistani address CRUD & profile/password update (Tiers 1–2)", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    const suffix = uniqueSuffix(testInfo.project.name);
    const email = `e2e.acct.${suffix}@zainwear.test`;
    const password = `AcctPass#${suffix}1`;
    const nextPassword = `AcctPass#${suffix}2`;
    const userIds: string[] = [];

    const ctx = await browser.newContext({ ...testInfo.project.use, storageState: undefined });
    const page = await ctx.newPage();
    const errors = attachErrorCollectors(page);

    try {
      const signUpRes = await page.request.post("/api/auth/sign-up/email", {
        data: { name: "Tariq Mahmood", email, password, phoneNumber: randomPkPhone() },
        headers: MUTATION_HEADERS,
      });
      expect(signUpRes.ok()).toBe(true);
      const userId = findUserIdByEmail(email);
      if (userId) userIds.push(userId);

      await page.goto("/account/orders");
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("heading", { name: "No orders yet" })).toBeVisible();

      await page.goto("/account/addresses");
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("heading", { name: "No saved addresses yet" })).toBeVisible();

      // Add first address
      await page.getByRole("button", { name: "Add address" }).first().click();
      await page.getByLabel(/Label/).fill("Home");
      await page.getByLabel("Recipient name").fill("Tariq Mahmood");
      await page.getByLabel("Mobile number").fill(randomPkPhone());
      await page.getByRole("combobox", { name: "City" }).click();
      await page.getByRole("option", { name: "Islamabad", exact: true }).click();
      await expect(page.getByRole("option")).toHaveCount(0); // let the city list finish closing
      await page.getByLabel("Full address").fill("House 5, Street 12, F-8/3, Islamabad");
      await page.getByRole("button", { name: "Save address" }).click();
      await expect(page.getByText("Address saved.")).toBeVisible();

      // Add second address and set default
      await page.getByRole("button", { name: "Add address" }).first().click();
      await page.getByLabel(/Label/).fill("Office");
      await page.getByLabel("Recipient name").fill("Tariq Office");
      await page.getByLabel("Mobile number").fill(randomPkPhone());
      await page.getByRole("combobox", { name: "City" }).click();
      await page.getByRole("option", { name: "Rawalpindi", exact: true }).click();
      await expect(page.getByRole("option")).toHaveCount(0); // let the city list finish closing
      await page.getByLabel("Full address").fill("Suite 4, Blue Area Plaza, Rawalpindi");
      await page.getByLabel("Use as default delivery address").check();
      await page.getByRole("button", { name: "Save address" }).click();
      await expect(page.getByText("Default").first()).toBeVisible();

      // Delete first address
      await page.getByRole("button", { name: "Delete" }).first().click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: /Delete/i }).click();
      await expect(page.getByText("Address removed.")).toBeVisible();

      // Profile & password change on its own account section
      await page.goto("/account/profile");
      await page.waitForLoadState("networkidle");
      await page.getByLabel("Full name").fill("Tariq M. Updated");
      await page.getByRole("button", { name: "Save details" }).click();
      await expect(page.getByText("Profile updated.")).toBeVisible();

      await page.getByLabel("Current password").fill(password);
      await page.getByLabel("New password", { exact: true }).fill(nextPassword);
      await page.getByLabel("Confirm new password").fill(nextPassword);
      await page.getByRole("button", { name: "Update password" }).click();
      await expect(page.getByText("Password updated.")).toBeVisible();

      await assertNoOverflow(page, "/account profile & addresses");
      errors.assertClean();
    } finally {
      await ctx.close();
      cleanupDbRows({ userIds });
    }
  });

  test("guest wishlist persists, merges on sign-in, moves available items to bag & disables OOS (Tiers 1–3)", async ({
    browser,
    playwright,
  }, testInfo) => {
    test.setTimeout(90_000);
    const admin = await playwright.request.newContext({
      baseURL: testInfo.project.use.baseURL,
      storageState: ADMIN_STATE,
    });
    const bag = createEmptyCleanupBag();
    const userIds: string[] = [];
    const suffix = uniqueSuffix(testInfo.project.name);
    const email = `e2e.wish.${suffix}@zainwear.test`;
    const password = `WishPass#${suffix}1`;

    const ctx = await browser.newContext({ ...testInfo.project.use, storageState: undefined });
    const page = await ctx.newPage();
    const errors = attachErrorCollectors(page);

    try {
      const inStock = await seedCatalogFixture(admin, `win-${suffix}`, {
        name: `Wishlist Ready ${suffix}`,
        primaryStock: 4,
        imageCount: 1,
      });
      bag.productIds.push(inStock.product.id);
      bag.categoryIds.push(inStock.categoryId);
      bag.brandIds.push(inStock.brandId);
      bag.tagIds.push(inStock.tagId);

      const oos = await seedCatalogFixture(admin, `woos-${suffix}`, {
        name: `Wishlist OOS ${suffix}`,
        primaryStock: 0,
        imageCount: 1,
      });
      bag.productIds.push(oos.product.id);
      bag.categoryIds.push(oos.categoryId);
      bag.brandIds.push(oos.brandId);
      bag.tagIds.push(oos.tagId);

      // Save both items as guest
      for (const item of [inStock, oos]) {
        await page.goto(item.product.url);
        await page.waitForLoadState("networkidle");
        await page.getByRole("button", { name: /Save to wishlist/i }).locator("visible=true").first().click();
      }

      await page.goto("/account/wishlist");
      await page.waitForLoadState("networkidle");
      await expect(page.getByText("Sign in to sync your saved items across devices.")).toBeVisible();
      await expect(page.getByRole("heading", { name: "Saved items", exact: true })).toBeVisible();
      await expect(page.getByText("2 items")).toBeVisible();

      // OOS item has disabled Out of stock button
      const oosCard = page.locator("article").filter({ hasText: oos.product.name });
      await expect(oosCard.getByRole("button", { name: "Out of stock" })).toBeDisabled();

      // Sign up via /account/register and merge wishlist
      await page.getByRole("link", { name: "Sign in" }).first().click();
      await page.goto("/account/register");
      await page.waitForLoadState("networkidle");
      await page.getByLabel("Full name").fill("Zoya Ahmed");
      await page.getByLabel("Email address").fill(email);
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByLabel("Confirm password").fill(password);
      await page.getByRole("button", { name: "Create account", exact: true }).click();
      await expect(page).toHaveURL(/\/account$/, { timeout: 15_000 });
      const userId = findUserIdByEmail(email);
      if (userId) userIds.push(userId);

      await page.goto("/account/wishlist");
      await page.waitForLoadState("networkidle");
      await expect(page.getByText("Sign in to sync your saved items across devices.")).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Saved items", exact: true })).toBeVisible();
      await expect(page.getByText("2 items")).toBeVisible();

      // Move all available to bag (only the 1 in-stock item moves; CartDrawer opens with aria-hidden on banner)
      await visibleButton(page, "Move all available to bag").click();
      const drawer = page.getByTestId("cart-drawer");
      await expect(drawer).toBeVisible();
      await expect(drawer).toContainText(inStock.product.name);
      await page.keyboard.press("Escape");
      await expect(drawer).toBeHidden();
      await expect(page.getByRole("banner").getByRole("button", { name: "Bag, 1 item" })).toBeVisible();

      // Remove both items -> empty state
      const removeBtns = page.getByRole("button", { name: /Remove from wishlist/i });
      for (let n = await removeBtns.count(); n > 0; n--) {
        await removeBtns.first().click();
        await expect(removeBtns).toHaveCount(n - 1);
      }
      await expect(page.getByRole("heading", { name: "No saved items yet" })).toBeVisible();

      await assertNoOverflow(page, "/account/wishlist");
      errors.assertClean();
    } finally {
      await ctx.close();
      cleanupDbRows({ userIds });
      await cleanupCatalogFixture(admin, bag);
      await admin.dispose();
    }
  });

  test("account nav keeps one sidebar and highlights only the clicked section while it loads", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(60_000);
    const suffix = uniqueSuffix(testInfo.project.name);
    const email = `e2e.nav.${suffix}@zainwear.test`;
    const userIds: string[] = [];
    const ctx = await browser.newContext({ ...testInfo.project.use, storageState: undefined });
    const page = await ctx.newPage();
    const errors = attachErrorCollectors(page);

    try {
      const signUpRes = await page.request.post("/api/auth/sign-up/email", {
        data: { name: "Nav Check", email, password: `NavPass#${suffix}1` },
        headers: MUTATION_HEADERS,
      });
      expect(signUpRes.ok()).toBe(true);
      const userId = findUserIdByEmail(email);
      if (userId) userIds.push(userId);

      await page.goto("/account/wishlist");
      await page.waitForLoadState("networkidle");
      const nav = page.getByRole("navigation", { name: "Your account" }).or(
        page.getByRole("complementary", { name: "Your account" }),
      ).locator("visible=true");

      // Record every highlighted item and mark the nav so a remount would show.
      await nav.evaluate((el) => {
        el.setAttribute("data-e2e-kept", "");
        const w = window as unknown as { __highlights: string[] };
        w.__highlights = [];
        const rec = () => {
          const label = el.querySelector("[data-highlighted]")?.textContent?.trim() ?? "(none)";
          if (w.__highlights.at(-1) !== label) w.__highlights.push(label);
        };
        rec();
        new MutationObserver(rec).observe(el, { attributes: true, subtree: true });
      });

      for (const [label, url] of [
        ["Saved addresses", "/account/addresses"],
        ["Profile & password", "/account/profile"],
        ["Overview", "/account"],
      ] as const) {
        await nav.getByRole("link", { name: label }).click();
        await expect(page).toHaveURL(new RegExp(`${url}$`));
        await expect(nav.getByRole("link", { name: label })).toHaveAttribute("aria-current", "page");
      }
      await expect(page.getByRole("heading", { name: /Welcome back/ })).toBeVisible();

      // One nav the whole way, and no section other than the clicked ones was ever highlighted.
      await expect(page.locator("[data-e2e-kept]")).toHaveCount(1);
      const highlights = await page.evaluate(() => (window as unknown as { __highlights: string[] }).__highlights);
      expect(highlights).toEqual(["Wishlist", "Saved addresses", "Profile & password", "Overview"]);
      errors.assertClean();
    } finally {
      await ctx.close();
      cleanupDbRows({ userIds });
    }
  });
});

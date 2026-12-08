import { expect, test } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";
import {
  assertImagesLoaded,
  assertMinTapTarget,
  assertNoOverflow,
  attachErrorCollectors,
  uniqueSuffix,
  visibleButton,
} from "./helpers/assertions";
import {
  apiJson,
  cleanupCatalogFixture,
  createEmptyCleanupBag,
  seedCatalogFixture,
  uploadProductImages,
} from "./helpers/fixtures";

test.skip(
  !process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD,
  "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env",
);

test.describe("Storefront home, /shop, ProductCard, Quick View, PDP & search (Tiers 1–2)", () => {
  test("homepage shows editorial sections, wishlist header badge updates, and 2026 footer (Tier 1)", async ({
    page,
    playwright,
  }, testInfo) => {
    test.setTimeout(90_000);
    const admin = await playwright.request.newContext({
      baseURL: testInfo.project.use.baseURL,
      storageState: ADMIN_STATE,
    });
    const bag = createEmptyCleanupBag();
    const errors = attachErrorCollectors(page);

    try {
      const suffix = uniqueSuffix(testInfo.project.name);
      const featured = await seedCatalogFixture(admin, `home-${suffix}`, {
        name: `Home Editorial Tracksuit ${suffix}`,
        price: 499_900,
        salePrice: 399_900,
        isFeatured: true,
        imageCount: 2,
      });
      bag.productIds.push(featured.product.id);
      bag.categoryIds.push(featured.categoryId);
      bag.brandIds.push(featured.brandId);
      bag.tagIds.push(featured.tagId);

      await page.goto("/");
      await page.waitForLoadState("networkidle");

      const header = page.getByRole("banner");
      await expect(header.getByRole("link", { name: "Wishlist, empty" })).toBeVisible();

      const main = page.getByRole("main");
      await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.locator("#how-it-works ol > li")).toHaveCount(3);
      await expect(page.getByRole("contentinfo")).toContainText(/2026/);

      // Editorial sections (Featured / New arrivals / On sale) when populated
      const card = main.locator("article").filter({ hasText: featured.product.name }).first();
      if ((await card.count()) > 0) {
        const wishlistBtn = card.getByRole("button", { name: /Save to wishlist|Wishlist/i }).first();
        await wishlistBtn.click();
        await expect(header.getByRole("link", { name: "Wishlist, 1 saved item" })).toBeVisible();
      } else {
        await page.goto(featured.product.url);
        await page.waitForLoadState("networkidle");
        await page.getByRole("button", { name: /Save to wishlist/i }).locator("visible=true").first().click();
        await expect(header.getByRole("link", { name: "Wishlist, 1 saved item" })).toBeVisible();
      }

      await assertNoOverflow(page, "home");
      await assertImagesLoaded(page);
      errors.assertClean();
    } finally {
      await cleanupCatalogFixture(admin, bag);
      await admin.dispose();
    }
  });

  test("/shop listing supports multi-facet filtering, PKR range, sorting, and Load more (Tier 1 & Tier 2)", async ({
    page,
    playwright,
  }, testInfo) => {
    test.setTimeout(120_000);
    const admin = await playwright.request.newContext({
      baseURL: testInfo.project.use.baseURL,
      storageState: ADMIN_STATE,
    });
    const bag = createEmptyCleanupBag();
    const errors = attachErrorCollectors(page);
    const suffix = uniqueSuffix(testInfo.project.name);

    try {
      const cat = await apiJson<{ id: number; slug: string }>(
        admin,
        "POST",
        "/api/admin/categories",
        { name: `Shop Cat ${suffix}`, slug: `shop-cat-${suffix}`, isActive: true },
      );
      bag.categoryIds.push(cat.id);

      const seededNames: string[] = [];
      for (let i = 0; i < 13; i++) {
        const isSale = i === 0;
        const p = await seedCatalogFixture(admin, `sh-${i}-${suffix}`, {
          categoryId: cat.id,
          brandId: null,
          name: `Shop Tracksuit ${suffix} ${String(i + 1).padStart(2, "0")}`,
          price: isSale ? 699_900 : 300_000 + i * 25_000,
          salePrice: isSale ? 449_900 : null,
          primaryStock: i === 12 ? 0 : 5,
          imageCount: 1,
        });
        bag.productIds.push(p.product.id);
        if (p.tagId) bag.tagIds.push(p.tagId);
        seededNames.push(p.product.name);
      }

      await page.goto(`/shop?category=${cat.slug}`);
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("heading", { level: 1, name: /Shop all tracksuits/i })).toBeVisible();
      await assertNoOverflow(page, "/shop");

      // Pagination via Load more (12 -> 13)
      const loadMore = page.getByRole("button", { name: "Load more" });
      await expect(loadMore).toBeVisible();
      await loadMore.click();
      await expect(page.locator("article").filter({ hasText: seededNames[12]! })).toBeVisible();

      // Open filter drawer on mobile (<640px) or sidebar toggle on tablet (640px–1023px)
      const filtersBtn = page
        .getByRole("button", { name: /^(?:Filters(?:\s*\(\d+\))?|Show filters(?:\s*\d+)?)$/i })
        .locator("visible=true");
      const showResultsBtn = page.getByRole("button", { name: /Show results/i });
      if ((await filtersBtn.count()) > 0) {
        await filtersBtn.first().click();
      }

      const onSaleCheckbox = page.getByLabel("On sale only").locator("visible=true").first();
      await onSaleCheckbox.check();
      if (await showResultsBtn.isVisible()) {
        await showResultsBtn.click();
        await expect(page.getByRole("dialog")).toBeHidden();
      }
      await expect(page.locator("article").filter({ hasText: seededNames[0]! })).toBeVisible();
      await expect(page.locator("article").filter({ hasText: seededNames[1]! })).toHaveCount(0);

      // Re-open mobile Sheet before filling Min/Max if needed
      const reopenFilters = page
        .getByRole("button", { name: /^Filters/i })
        .locator("visible=true");
      if ((await reopenFilters.count()) > 0 && !(await page.getByLabel("Min").locator("visible=true").count())) {
        await reopenFilters.first().click();
      }

      // Tier 2: Impossible price range shows empty state + Clear all restores
      const minInput = page.getByLabel("Min").locator("visible=true").first();
      const maxInput = page.getByLabel("Max").locator("visible=true").first();
      await minInput.fill("99000");
      await maxInput.fill("99500");
      await page.getByRole("button", { name: "Apply", exact: true }).locator("visible=true").first().click();
      if (await showResultsBtn.isVisible()) {
        await showResultsBtn.click();
        await expect(page.getByRole("dialog")).toBeHidden();
      }
      await expect(
        page.getByRole("heading", { name: /No tracksuits match these filters|No products match/i }),
      ).toBeVisible();

      // Clear all drops every filter, category included, so the page lists the whole shop. Parallel specs
      // seed products too, so check the filters are gone, then scope back to this test's category.
      await page.getByRole("button", { name: "Clear all" }).locator("visible=true").first().click();
      await expect(page).not.toHaveURL(/[?&](min|max|category)=/);
      await expect(
        page.getByRole("heading", { name: /No tracksuits match these filters|No products match/i }),
      ).toHaveCount(0);
      await page.goto(`/shop?category=${cat.slug}`);
      await expect(page.locator("article").filter({ hasText: seededNames[12]! })).toBeVisible();

      // Close tablet sidebar if open before sorting
      const hideFiltersBtn = page.getByRole("button", { name: /^Hide filters/i }).locator("visible=true");
      if ((await hideFiltersBtn.count()) > 0) {
        await hideFiltersBtn.first().click();
      }

      // Sort Price: Low to High
      // Radix Select picks on pointer-up; under load a tap can land mid-animation and be dropped, so retry
      // the pick with a short per-try limit instead of letting one click wait out the whole test.
      const sortTrigger = page.getByRole("combobox", { name: "Sort by" });
      const priceAsc = page.getByRole("option", { name: "Price: Low to High", exact: true });
      await expect(async () => {
        if (!(await priceAsc.isVisible())) await sortTrigger.click({ timeout: 5_000 });
        await priceAsc.click({ timeout: 5_000 });
        await expect(page).toHaveURL(/sort=price_asc/, { timeout: 5_000 });
      }).toPass({ timeout: 45_000 });
      await expect(sortTrigger).toContainText("Price: Low to High");

      await assertNoOverflow(page, "/shop filtered");
      errors.assertClean();
    } finally {
      await cleanupCatalogFixture(admin, bag);
      await admin.dispose();
    }
  });

  test("ProductCard hover crossfade, Quick-Add, mobile 44px tap targets, OOS card & Quick View dialog (Tiers 1–2)", async ({
    page,
    playwright,
    hasTouch,
  }, testInfo) => {
    test.setTimeout(90_000);
    const admin = await playwright.request.newContext({
      baseURL: testInfo.project.use.baseURL,
      storageState: ADMIN_STATE,
    });
    const bag = createEmptyCleanupBag();
    const errors = attachErrorCollectors(page);
    const suffix = uniqueSuffix(testInfo.project.name);

    try {
      const cat = await apiJson<{ id: number; slug: string }>(
        admin,
        "POST",
        "/api/admin/categories",
        { name: `Card Cat ${suffix}`, slug: `card-cat-${suffix}`, isActive: true },
      );
      bag.categoryIds.push(cat.id);

      const activeProduct = await seedCatalogFixture(admin, `card-${suffix}`, {
        categoryId: cat.id,
        withSizeAndColorVariants: true,
        price: 499_900,
        salePrice: 399_900,
        primaryStock: 4,
        secondaryStock: 3,
        imageCount: 2,
      });
      bag.productIds.push(activeProduct.product.id);
      bag.brandIds.push(activeProduct.brandId);
      bag.tagIds.push(activeProduct.tagId);

      const oosProduct = await seedCatalogFixture(admin, `oos-${suffix}`, {
        categoryId: cat.id,
        name: `OOS Tracksuit ${suffix}`,
        primaryStock: 0,
        imageCount: 1,
      });
      bag.productIds.push(oosProduct.product.id);
      bag.brandIds.push(oosProduct.brandId);
      bag.tagIds.push(oosProduct.tagId);

      await page.goto(`/${cat.slug}`);
      await page.waitForLoadState("networkidle");

      const activeCard = page.locator("article").filter({ hasText: activeProduct.product.name }).first();
      const oosCard = page.locator("article").filter({ hasText: oosProduct.product.name }).first();

      // Tier 2: OOS card displays Out of stock badge and hides quick-add trigger
      await expect(oosCard.getByText("Out of stock")).toBeVisible();
      await expect(oosCard.getByRole("button", { name: new RegExp(`Quick add ${oosProduct.product.name}`) })).toHaveCount(0);

      // Color swatches visible on multi-color product
      await expect(activeCard.getByTestId("card-swatches")).toBeVisible();

      // Viewport-specific ProductCard interaction (desktop hover vs touch + button)
      if (!hasTouch && (page.viewportSize()?.width ?? 1280) >= 1024) {
        await activeCard.hover();
        const quickAddBar = activeCard.getByTestId("card-quick-add");
        await expect(quickAddBar).toBeVisible();
      } else {
        const plusBtn = activeCard.getByRole("button", { name: `Quick add ${activeProduct.product.name}` });
        await assertMinTapTarget(plusBtn, 44);
        await plusBtn.click();
        await expect(activeCard.getByTestId("card-quick-add")).toBeVisible();
      }

      // Quick View dialog
      const quickViewTrigger = activeCard.getByRole("button", {
        name: `Quick view ${activeProduct.product.name}`,
      });
      if ((page.viewportSize()?.width ?? 1280) < 1024) {
        await assertMinTapTarget(quickViewTrigger, 44);
      }
      await quickViewTrigger.click();

      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText(activeProduct.product.name)).toBeVisible();
      await expect(dialog.getByText(/SKU:/i)).toBeVisible();

      const nextPhoto = dialog.getByRole("button", { name: "Next photo" });
      await expect(nextPhoto).toBeVisible();
      await nextPhoto.click();
      await expect(dialog.getByRole("button", { name: "View photo 2" })).toHaveAttribute("aria-current", "true");

      await dialog.getByRole("button", { name: "Add to bag", exact: true }).click();
      await expect(page.getByTestId("cart-drawer")).toBeVisible();
      await page.keyboard.press("Escape");

      // Reopen Quick View and follow "View full product details"
      if (!hasTouch && (page.viewportSize()?.width ?? 1280) >= 1024) {
        await activeCard.hover();
      }
      await quickViewTrigger.click();
      const reopened = page.getByRole("dialog");
      await reopened.getByRole("link", { name: /View full product details/i }).click();
      await expect(page).toHaveURL(new RegExp(`${activeProduct.product.slug}$`));

      await assertNoOverflow(page, "PDP from Quick View");
      await assertImagesLoaded(page);
      errors.assertClean();
    } finally {
      await cleanupCatalogFixture(admin, bag);
      await admin.dispose();
    }
  });

  test("PDP 5-thumb gallery, hover zoom, fullscreen lightbox, variants, OOS lock & mobile sticky CTA (Tiers 1–2)", async ({
    page,
    playwright,
    hasTouch,
  }, testInfo) => {
    test.setTimeout(90_000);
    const admin = await playwright.request.newContext({
      baseURL: testInfo.project.use.baseURL,
      storageState: ADMIN_STATE,
    });
    const bag = createEmptyCleanupBag();
    const errors = attachErrorCollectors(page);
    const suffix = uniqueSuffix(testInfo.project.name);

    try {
      const f = await seedCatalogFixture(admin, `pdp-${suffix}`, {
        withSizeAndColorVariants: true,
        price: 549_900,
        salePrice: 449_900,
        primaryStock: 3,
        secondaryStock: 2,
        imageCount: 2,
      });
      bag.productIds.push(f.product.id);
      bag.categoryIds.push(f.categoryId);
      bag.brandIds.push(f.brandId);
      bag.tagIds.push(f.tagId);
      await uploadProductImages(admin, f.product.id, 3); // 5 total gallery photos

      await page.goto(f.product.url);
      await page.waitForLoadState("networkidle");

      // Click 3rd thumbnail in thumbnail strip (disambiguated from mobile carousel dots)
      await page.getByRole("button", { name: "View photo 3" }).locator("visible=true").last().click();
      await expect(page.getByText("3 / 5")).toBeVisible();

      // Desktop hover magnifier: a lens follows the mouse while the photo itself stays unscaled.
      const zoomStage = page.getByRole("button", { name: "Zoom photo" }).first();
      if (!hasTouch && (page.viewportSize()?.width ?? 1280) >= 1024) {
        await zoomStage.hover();
        await expect(zoomStage.getByTestId("zoom-lens")).toBeVisible();
        const mainImgStyle = await zoomStage.locator("img").first().getAttribute("style");
        expect(mainImgStyle ?? "").not.toContain("scale(");
        // The lens magnifies exactly the spot under the cursor, including near the edges.
        for (const [fx, fy] of [[0.5, 0.5], [0.04, 0.04], [0.96, 0.3], [0.5, 0.96]]) {
          // Bring the target spot to mid-viewport, clear of the sticky header.
          await page.evaluate(() => window.scrollTo(0, 0));
          const top = (await zoomStage.boundingBox())!;
          await page.evaluate((y) => window.scrollTo(0, Math.max(0, y - 400)), top.y + top.height * fy);
          const stageBox = (await zoomStage.boundingBox())!;
          const cx = stageBox.x + stageBox.width * fx;
          const cy = stageBox.y + stageBox.height * fy;
          await page.mouse.move(cx, cy);
          await expect(async () => {
            const big = (await zoomStage.getByTestId("zoom-lens").locator("img").boundingBox({ timeout: 500 }))!;
            expect(Math.abs((cx - big.x) / big.width - fx)).toBeLessThan(0.005);
            expect(Math.abs((cy - big.y) / big.height - fy)).toBeLessThan(0.005);
          }).toPass({ timeout: 2000 });
        }
        await page.mouse.move(0, 0);
        await expect(zoomStage.getByTestId("zoom-lens")).toHaveCount(0);
      }

      // Open & close fullscreen lightbox
      await zoomStage.click();
      const closeZoomBtn = page.getByRole("button", { name: "Close zoom" });
      await expect(closeZoomBtn).toBeVisible();
      await closeZoomBtn.click();
      await expect(closeZoomBtn).toBeHidden();

      // Switch to OOS variant (XL) -> disabled Add to bag / Buy now
      await page.getByRole("radio", { name: "XL, sold out", exact: true }).click();
      await expect(visibleButton(page, "Add to bag")).toBeDisabled();
      await expect(visibleButton(page, "Buy now")).toBeDisabled();

      // Switch back to in-stock variant (M) -> cap qty at stock (3)
      await page.getByRole("radio", { name: /^Black/ }).click();
      await page.getByRole("radio", { name: "M", exact: true }).click();
      const plus = page.getByRole("button", { name: "Increase quantity" }).locator("visible=true").first();
      await plus.click();
      await plus.click();
      await expect(plus).toBeDisabled();

      // Mobile sticky CTA verification when scrolled down
      if ((page.viewportSize()?.width ?? 1280) < 1024) {
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        const stickyBar = page.getByRole("region", { name: "Quick add to bag" });
        await expect(stickyBar).toBeVisible();
        const stickyAdd = stickyBar.getByRole("button", { name: "Add to bag", exact: true });
        await assertMinTapTarget(stickyAdd, 44);
      }

      await assertNoOverflow(page, "PDP");
      await assertImagesLoaded(page);
      errors.assertClean();
    } finally {
      await cleanupCatalogFixture(admin, bag);
      await admin.dispose();
    }
  });

  test("search <2 chars guard, SKU match, and no-results popular fallback (Tier 2)", async ({
    page,
    playwright,
  }, testInfo) => {
    test.setTimeout(60_000);
    const admin = await playwright.request.newContext({
      baseURL: testInfo.project.use.baseURL,
      storageState: ADMIN_STATE,
    });
    const bag = createEmptyCleanupBag();
    const errors = attachErrorCollectors(page);
    const suffix = uniqueSuffix(testInfo.project.name);

    try {
      const f = await seedCatalogFixture(admin, `srch-${suffix}`, {
        name: `Merino Tracksuit ${suffix}`,
        primaryStock: 4,
        imageCount: 1,
      });
      bag.productIds.push(f.product.id);
      bag.categoryIds.push(f.categoryId);
      bag.brandIds.push(f.brandId);
      bag.tagIds.push(f.tagId);

      await page.goto("/");
      await page.waitForLoadState("networkidle");

      const searchBox = page.getByRole("searchbox", { name: "Search products" }).locator("visible=true").first();
      await searchBox.fill("z");
      await expect(page.getByRole("listbox", { name: "Search suggestions" })).toHaveCount(0);

      const sku = f.product.variants[0]!.sku;
      await page.goto(`/search?q=${encodeURIComponent(sku)}`);
      await page.waitForLoadState("networkidle");
      await expect(page.locator("article").filter({ hasText: f.product.name })).toBeVisible();

      await page.goto(`/search?q=doesnotexist${suffix}`);
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("heading", { name: /No results for/i })).toBeVisible();
      await expect(page.getByRole("heading", { name: /Popular right now/i })).toBeVisible();

      await assertNoOverflow(page, "/search");
      errors.assertClean();
    } finally {
      await cleanupCatalogFixture(admin, bag);
      await admin.dispose();
    }
  });
});

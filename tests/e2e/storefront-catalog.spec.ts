import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";

// Phase 4: Storefront catalog (category listing, filters, sort, load more, product detail)
// and admin banners / home sections pages across 375 / 768 / 1280 px viewports.

const noOverflow = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;

interface SeededAttrValues {
  sizeMId: number;
  sizeLId: number;
  colorBlackId: number;
  colorNavyId: number;
}

interface CleanupBag {
  productIds: number[];
  categoryIds: number[];
  brandIds: number[];
}

function makeSlugTag(projectName: string): string {
  const safeProject = projectName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const rand = Math.random().toString(36).slice(2, 6);
  return `${safeProject}-${Date.now().toString(36)}-${rand}`;
}

const API_ORIGIN = "http://localhost:3000";
const MUTATION_HEADERS = { Origin: API_ORIGIN };

async function apiJson<T>(request: APIRequestContext, method: "GET" | "POST" | "PATCH", url: string, data?: unknown): Promise<T> {
  const res =
    method === "GET"
      ? await request.get(url)
      : method === "POST"
        ? await request.post(url, { data, headers: MUTATION_HEADERS })
        : await request.patch(url, { data, headers: MUTATION_HEADERS });
  if (!res.ok()) {
    throw new Error(`${method} ${url} failed (${res.status()}): ${await res.text()}`);
  }
  return (await res.json()) as T;
}

async function getHiddenE2ECategoryId(request: APIRequestContext): Promise<number> {
  const { categories } = await apiJson<{ categories: Array<{ id: number; slug: string }> }>(
    request,
    "GET",
    "/api/admin/categories",
  );
  const existing = categories.find((c) => c.slug === "e2e-tests");
  if (existing) return existing.id;
  const created = await apiJson<{ id: number }>(request, "POST", "/api/admin/categories", {
    name: "E2E tests",
    slug: "e2e-tests",
    isActive: false,
  });
  return created.id;
}

async function getSeededAttributes(request: APIRequestContext): Promise<SeededAttrValues> {
  const { attributes } = await apiJson<{
    attributes: Array<{
      id: number;
      slug: string;
      kind: string;
      values: Array<{ id: number; slug: string; value: string }>;
    }>;
  }>(request, "GET", "/api/admin/attributes");

  const sizeAttr = (attributes.find((a) => a.slug === "size") ?? attributes.find((a) => a.kind === "size"));
  const colorAttr = (attributes.find((a) => a.slug === "colour") ?? attributes.find((a) => a.kind === "color"));
  const sizeM = sizeAttr?.values.find((v) => v.slug === "m");
  const sizeL = sizeAttr?.values.find((v) => v.slug === "l");
  const colorBlack = colorAttr?.values.find((v) => v.slug === "black");
  const colorNavy = colorAttr?.values.find((v) => v.slug === "navy");

  if (!sizeM || !sizeL || !colorBlack || !colorNavy) {
    throw new Error("Expected seeded Size (M, L) and Colour (Black, Navy) attribute values.");
  }

  return {
    sizeMId: sizeM.id,
    sizeLId: sizeL.id,
    colorBlackId: colorBlack.id,
    colorNavyId: colorNavy.id,
  };
}

/**
 * Cleans up all created products, categories, and brands so no stray E2E fixtures pollute the local DB.
 * Moves products into the hidden `e2e-tests` category before soft-deleting so the created test categories
 * have zero product references and can be permanently deleted.
 */
async function cleanupFixture(request: APIRequestContext, bag: CleanupBag): Promise<void> {
  const hiddenCatId = bag.productIds.length > 0 ? await getHiddenE2ECategoryId(request).catch(() => null) : null;

  for (const productId of bag.productIds) {
    if (hiddenCatId !== null) {
      await request
        .patch(`/api/admin/products/${productId}`, { data: { categoryId: hiddenCatId }, headers: MUTATION_HEADERS })
        .catch(() => {});
    }
    await request.delete(`/api/admin/products/${productId}`, { headers: MUTATION_HEADERS }).catch(() => {});
  }

  // Delete sub-categories before parent categories (reverse insertion order).
  for (const categoryId of [...bag.categoryIds].reverse()) {
    const del = await request.delete(`/api/admin/categories/${categoryId}`, { headers: MUTATION_HEADERS }).catch(() => null);
    if (!del || !del.ok()) {
      await request
        .patch(`/api/admin/categories/${categoryId}`, { data: { isActive: false }, headers: MUTATION_HEADERS })
        .catch(() => {});
    }
  }

  for (const brandId of bag.brandIds) {
    await request.delete(`/api/admin/brands/${brandId}`, { headers: MUTATION_HEADERS }).catch(() => {});
  }
}

async function selectSortOption(page: Page, optionLabel: string): Promise<void> {
  const trigger = page.getByRole("combobox", { name: "Sort by" });
  await expect(async () => {
    await trigger.click();
    await expect(page.getByRole("option", { name: optionLabel, exact: true })).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
  await page.getByRole("option", { name: optionLabel, exact: true }).click();
}

test.use({ storageState: ADMIN_STATE });
test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");

test.describe("Phase 4 storefront catalog & admin home management", () => {
  test("category listing: sub-category chips, out-of-stock badge, load more, sort, and responsive filters (FR-2.1–2.5)", async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    const bag: CleanupBag = { productIds: [], categoryIds: [], brandIds: [] };
    const tag = makeSlugTag(testInfo.project.name);
    const skuBase = tag.toUpperCase().replace(/[^A-Z0-9]+/g, "");

    try {
      const attrs = await getSeededAttributes(page.request);

      // 1 parent category + 2 sub-categories + 1 brand.
      const parent = await apiJson<{ id: number; slug: string; name: string }>(
        page.request,
        "POST",
        "/api/admin/categories",
        { name: `E2E Tracksuits ${tag}`, slug: `e2e-parent-${tag}`, isActive: true },
      );
      bag.categoryIds.push(parent.id);

      const subA = await apiJson<{ id: number; slug: string; name: string }>(
        page.request,
        "POST",
        "/api/admin/categories",
        { name: `Winter Fleece ${tag}`, slug: `e2e-sub-a-${tag}`, parentId: parent.id, isActive: true },
      );
      bag.categoryIds.push(subA.id);

      const subB = await apiJson<{ id: number; slug: string; name: string }>(
        page.request,
        "POST",
        "/api/admin/categories",
        { name: `Summer Mesh ${tag}`, slug: `e2e-sub-b-${tag}`, parentId: parent.id, isActive: true },
      );
      bag.categoryIds.push(subB.id);

      const brand = await apiJson<{ id: number; slug: string; name: string }>(
        page.request,
        "POST",
        "/api/admin/brands",
        { name: `ZainPro ${tag}`, slug: `e2e-brand-${tag}` },
      );
      bag.brandIds.push(brand.id);

      // Seed 13 published products so default page limit (12) exercises Load more:
      // - 10 mid-priced Size M / Black products
      // - 1 cheapest (Rs. 1,500) with Size M & L + Brand
      // - 1 priciest (Rs. 9,500) with Size L + Navy + Brand
      // - 1 out-of-stock (Rs. 4,000, stock 0) created last so it appears on page 1 under "Newest"
      for (let i = 1; i <= 10; i++) {
        const created = await apiJson<{ id: number }>(page.request, "POST", "/api/admin/products", {
          name: `E2E Everyday Suit ${i} ${tag}`,
          slug: `e2e-filler-${i}-${tag}`,
          categoryId: i % 2 === 0 ? subB.id : subA.id,
          price: (3000 + i * 80) * 100,
          status: "published",
          variants: [
            {
              sku: `${skuBase}F${i}`,
              stock: 3,
              optionValueIds: [attrs.sizeMId, attrs.colorBlackId],
            },
          ],
        });
        bag.productIds.push(created.id);
      }

      const cheapestName = `E2E Budget Runner ${tag}`;
      const cheapest = await apiJson<{ id: number }>(page.request, "POST", "/api/admin/products", {
        name: cheapestName,
        slug: `e2e-cheapest-${tag}`,
        categoryId: subA.id,
        brandId: brand.id,
        price: 150000, // Rs. 1,500
        status: "published",
        variants: [
          { sku: `${skuBase}CHPM`, stock: 5, optionValueIds: [attrs.sizeMId, attrs.colorBlackId] },
          { sku: `${skuBase}CHPL`, stock: 4, optionValueIds: [attrs.sizeLId, attrs.colorBlackId] },
        ],
      });
      bag.productIds.push(cheapest.id);

      const priciestName = `E2E Apex Fleece ${tag}`;
      const priciest = await apiJson<{ id: number }>(page.request, "POST", "/api/admin/products", {
        name: priciestName,
        slug: `e2e-priciest-${tag}`,
        categoryId: subB.id,
        brandId: brand.id,
        price: 950000, // Rs. 9,500
        status: "published",
        variants: [
          { sku: `${skuBase}PRCL`, stock: 6, optionValueIds: [attrs.sizeLId, attrs.colorNavyId] },
        ],
      });
      bag.productIds.push(priciest.id);

      const outOfStockName = `E2E Soldout Joggers ${tag}`;
      const soldOut = await apiJson<{ id: number }>(page.request, "POST", "/api/admin/products", {
        name: outOfStockName,
        slug: `e2e-soldout-${tag}`,
        categoryId: subA.id,
        price: 400000, // Rs. 4,000
        status: "published",
        variants: [
          { sku: `${skuBase}OOS`, stock: 0, optionValueIds: [attrs.sizeMId, attrs.colorBlackId] },
        ],
      });
      bag.productIds.push(soldOut.id);

      // Navigate to parent category page.
      await page.goto(`/${parent.slug}`);
      await page.waitForLoadState("networkidle");

      await expect(page.getByRole("heading", { level: 1, name: parent.name })).toBeVisible();
      expect.soft(await page.evaluate(noOverflow), "initial category page overflow").toBe(0);

      // Sub-category navigation chips (FR-2.1).
      const subCatNav = page.getByRole("navigation", { name: "Sub-categories" });
      await expect(subCatNav).toBeVisible();
      await expect(subCatNav.getByRole("link", { name: `View all ${parent.name}` })).toBeVisible();
      await expect(subCatNav.getByRole("link", { name: new RegExp(subA.name) })).toBeVisible();
      await expect(subCatNav.getByRole("link", { name: new RegExp(subB.name) })).toBeVisible();

      // Out-of-stock badge visible on the 0-stock product card.
      const soldOutCard = page.locator("main article").filter({ hasText: outOfStockName });
      await expect(soldOutCard).toBeVisible();
      await expect(soldOutCard.getByText("Out of stock", { exact: true })).toBeVisible();

      // Load more pagination (FR-2.5): 12 shown initially out of 13.
      await expect(page.getByText("Showing 12 of 13 items").filter({ visible: true }).first()).toBeVisible();
      const loadMoreBtn = page.getByRole("button", { name: "Load more" });
      await expect(loadMoreBtn).toBeVisible();
      await loadMoreBtn.click();
      await expect(page.getByText("Showing 13 of 13 items").filter({ visible: true }).first()).toBeVisible();
      await expect(page.locator("main article")).toHaveCount(13);
      await expect(loadMoreBtn).toBeHidden();

      // Sort: Price: Low to High -> cheapest product appears first.
      await selectSortOption(page, "Price: Low to High");
      await expect(page).toHaveURL(/sort=price_asc/);
      await expect(page.locator("main article").first()).toContainText(cheapestName);

      // Sort: Price: High to Low -> priciest product appears first.
      await selectSortOption(page, "Price: High to Low");
      await expect(page).toHaveURL(/sort=price_desc/);
      await expect(page.locator("main article").first()).toContainText(priciestName);

      // Responsive Filters (FR-2.2, FR-2.3, NFR-1):
      // - Mobile (< 640px): bottom sheet opened via "Filters" button
      // - Tablet (640–1023px): collapsible sidebar opened via "Show filters" button
      // - Desktop (>= 1024px): fixed sidebar already visible
      const width = page.viewportSize()?.width ?? 1280;

      if (width < 640) {
        await expect(page.locator('aside[aria-label="Filters"]')).toBeHidden();
        await page.getByRole("button", { name: "Filters" }).click();
        const sheet = page.getByRole("dialog");
        await expect(sheet).toBeVisible();

        // Filter by Size L (matches only Cheapest + Priciest = 2 items).
        await sheet.getByRole("button", { name: /^L\s*\(2\)$/ }).click();
        await expect(sheet.getByRole("button", { name: /Show results \(2\)/ })).toBeVisible();
        await sheet.getByRole("button", { name: /Show results \(2\)/ }).click();
        await expect(sheet).toBeHidden();

        await expect(page).toHaveURL(/size=l/);
        await expect(page.locator("main article")).toHaveCount(2);
        await expect(page.locator("main article").first()).toContainText(priciestName);
        await expect(page.locator("main article").nth(1)).toContainText(cheapestName);

        // Clear filters, then verify "In stock only" hides the 0-stock product.
        await page.getByRole("button", { name: "Clear all" }).click();
        await expect(page.getByText(/^(Showing \d+ of )?13 items$/).locator("visible=true").first()).toBeVisible();

        await page.getByRole("button", { name: "Filters" }).click();
        await expect(sheet).toBeVisible();
        await sheet.getByRole("switch", { name: "In stock only" }).click();
        await expect(sheet.getByRole("button", { name: /Show results \(12\)/ })).toBeVisible();
        await sheet.getByRole("button", { name: /Show results \(12\)/ }).click();
        await expect(sheet).toBeHidden();

        await expect(page).toHaveURL(/inStock=true/);
        await expect(page.getByText(/^(Showing \d+ of )?12 items$/).locator("visible=true").first()).toBeVisible();
        await expect(page.locator("main article").filter({ hasText: outOfStockName })).toHaveCount(0);
      } else {
        if (width < 1024) {
          await page.getByRole("button", { name: /Show filters/ }).click();
        }
        const sidebar = page.locator('aside[aria-label="Filters"]:visible');
        await expect(sidebar).toBeVisible();

        // Filter by Size L directly in sidebar.
        await sidebar.getByRole("button", { name: /^L\s*\(2\)$/ }).click();
        await expect(page).toHaveURL(/size=l/);
        await expect(page.locator("main article")).toHaveCount(2);
        await expect(page.locator("main article").first()).toContainText(priciestName);
        await expect(page.locator("main article").nth(1)).toContainText(cheapestName);

        // Clear all filters, then toggle "In stock only".
        await sidebar.getByRole("button", { name: "Clear all" }).click();
        await expect(page.getByText(/^(Showing \d+ of )?13 items$/).locator("visible=true").first()).toBeVisible();

        await sidebar.getByRole("switch", { name: "In stock only" }).click();
        await expect(page).toHaveURL(/inStock=true/);
        await expect(page.getByText(/^(Showing \d+ of )?12 items$/).locator("visible=true").first()).toBeVisible();
        await expect(page.locator("main article").filter({ hasText: outOfStockName })).toHaveCount(0);
      }

      expect(await page.evaluate(noOverflow), "category page overflow after filtering").toBe(0);
      expect(errors).toEqual([]);
    } finally {
      await cleanupFixture(page.request, bag);
    }
  });

  test("product detail page: variants, stock-capped qty with Only X left, delivery/open-parcel, share, related, sticky mobile bar (FR-4.1–4.5, FR-4.7)", async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    const bag: CleanupBag = { productIds: [], categoryIds: [], brandIds: [] };
    const tag = makeSlugTag(testInfo.project.name);
    const skuBase = tag.toUpperCase().replace(/[^A-Z0-9]+/g, "");

    try {
      const attrs = await getSeededAttributes(page.request);

      const parent = await apiJson<{ id: number; slug: string }>(
        page.request,
        "POST",
        "/api/admin/categories",
        { name: `E2E Apparel ${tag}`, slug: `e2e-apparel-${tag}`, isActive: true },
      );
      bag.categoryIds.push(parent.id);

      const sub = await apiJson<{ id: number; slug: string }>(
        page.request,
        "POST",
        "/api/admin/categories",
        { name: `E2E Fleece ${tag}`, slug: `e2e-fleece-${tag}`, parentId: parent.id, isActive: true },
      );
      bag.categoryIds.push(sub.id);

      const brand = await apiJson<{ id: number; slug: string; name: string }>(
        page.request,
        "POST",
        "/api/admin/brands",
        { name: `ZainWearLab ${tag}`, slug: `e2e-lab-${tag}` },
      );
      bag.brandIds.push(brand.id);

      const mainName = `E2E Core Tracksuit ${tag}`;
      const mainSlug = `e2e-core-tracksuit-${tag}`;
      const skuM = `${skuBase}-M`;
      const skuL = `${skuBase}-L`;

      const mainProduct = await apiJson<{ id: number }>(page.request, "POST", "/api/admin/products", {
        name: mainName,
        slug: mainSlug,
        categoryId: sub.id,
        brandId: brand.id,
        price: 399900, // Rs. 3,999
        descriptionHtml: "<p>Heavyweight combed cotton fleece built for daily wear.</p>",
        specifications: [{ label: "Fabric", value: "320 GSM Cotton Fleece" }],
        status: "published",
        variants: [
          { sku: skuM, price: 399900, stock: 2, optionValueIds: [attrs.sizeMId] },
          { sku: skuL, price: 459900, stock: 5, optionValueIds: [attrs.sizeLId] },
        ],
      });
      bag.productIds.push(mainProduct.id);

      const relatedName = `E2E Matching Hoodie ${tag}`;
      const relatedProduct = await apiJson<{ id: number }>(page.request, "POST", "/api/admin/products", {
        name: relatedName,
        slug: `e2e-matching-hoodie-${tag}`,
        categoryId: sub.id,
        brandId: brand.id,
        price: 299900, // Rs. 2,999
        status: "published",
        variants: [{ sku: `${skuBase}-HOOD`, stock: 4, optionValueIds: [attrs.sizeMId] }],
      });
      bag.productIds.push(relatedProduct.id);

      await page.goto(`/${sub.slug}/${mainSlug}`);
      await page.waitForLoadState("networkidle");

      // Title, initial variant (Size M) price & SKU.
      await expect(page.getByRole("heading", { level: 1, name: mainName })).toBeVisible();
      const priceEl = page.getByTestId("product-price");
      await expect(priceEl).toHaveText("Rs. 3,999");
      await expect(page.getByText(`SKU: ${skuM}`)).toBeVisible();

      // Delivery & open-parcel trust box (FR-4.5, FR-R.1).
      const deliverySection = page.getByRole("region", { name: "Delivery & open parcel" });
      await expect(deliverySection).toBeVisible();
      await expect(deliverySection.locator("li")).toHaveCount(4);
      await expect(deliverySection.getByText(/delivery/i).first()).toBeVisible();
      await expect(deliverySection.getByText(/open/i).first()).toBeVisible();
      await expect(deliverySection.getByText("Cash on delivery available")).toBeVisible();
      await expect(deliverySection.getByRole("link", { name: "Read the exchange policy" })).toHaveAttribute(
        "href",
        "/pages/return-exchange-policy",
      );

      // Share buttons (FR-4.7): WhatsApp, Facebook, Copy link.
      await expect(page.getByRole("link", { name: "Share on WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\//);
      await expect(page.getByRole("link", { name: "Facebook" })).toHaveAttribute(
        "href",
        /^https:\/\/www\.facebook\.com\/sharer\//,
      );
      await expect(page.getByRole("button", { name: "Copy link" })).toBeVisible();

      // Related products section (FR-4.6).
      const relatedSection = page.getByRole("region", { name: "You may also like" });
      await expect(relatedSection).toBeVisible();
      await expect(relatedSection.getByRole("link", { name: new RegExp(relatedName) })).toBeVisible();

      // Quantity cap test (FR-4.4): Size M has stock = 2.
      const qtyInput = page.locator("#product-quantity");
      const incBtn = page.getByRole("button", { name: "Increase quantity" });
      await expect(qtyInput).toHaveValue("1");
      await expect(incBtn).toBeEnabled();

      await incBtn.click();
      await expect(qtyInput).toHaveValue("2");
      await expect(incBtn).toBeDisabled();
      await expect(page.getByRole("status").filter({ hasText: "Only 2 left" })).toBeVisible();

      // Variant switch test (FR-4.3): click Size L -> price updates to Rs. 4,599, SKU updates, + re-enables (stock = 5).
      const sizeLRadio = page.getByRole("radio", { name: "L", exact: true });
      await sizeLRadio.click();
      await expect(sizeLRadio).toHaveAttribute("aria-checked", "true");
      await expect(priceEl).toHaveText("Rs. 4,599");
      await expect(page.getByText(`SKU: ${skuL}`)).toBeVisible();
      await expect(incBtn).toBeEnabled();

      await incBtn.click();
      await expect(qtyInput).toHaveValue("3");

      // Sticky Add-to-bag bar (NFR-1): below lg, only once the main button has scrolled out of view.
      const width = page.viewportSize()?.width ?? 1280;
      const stickyBar = page.getByRole("region", { name: "Quick add to bag" });
      await expect(stickyBar).toBeHidden();
      if (width < 1024) {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await expect(stickyBar).toBeVisible();
        await expect(stickyBar.getByText("Rs. 4,599")).toBeVisible();
        await expect(stickyBar.getByRole("button", { name: "Add to bag" })).toBeVisible();
        await page.evaluate(() => window.scrollTo(0, 0));
      }

      expect(await page.evaluate(noOverflow), "product detail page overflow").toBe(0);
      expect(errors).toEqual([]);
    } finally {
      await cleanupFixture(page.request, bag);
    }
  });

  test("admin banners & home sections pages fit every screen without errors (FR-A5.2)", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => {
      // React dev-only performance-track bug (see helpers/assertions.ts); not app code.
      if (/^Failed to execute 'measure' on 'Performance': .*cannot have a negative time stamp\.$/.test(e.message)) return;
      errors.push(e.message);
    });

    // FR-A5.2: banners live in the "Banner slider" card on /admin/home-sections.
    // /admin/banners redirects there; add/edit keep their dedicated pages (no modal/drawer).
    await page.goto("/admin/banners");
    await expect(page).toHaveURL(/\/admin\/home-sections$/);
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { level: 1, name: "Home sections" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Banner slider" })).toBeVisible();
    expect(await page.evaluate(noOverflow), "/admin/home-sections overflow").toBe(0);

    await page.getByRole("link", { name: "Add banner" }).first().click();
    await expect(page).toHaveURL(/\/admin\/banners\/new$/);
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Back to home sections" })).toBeVisible();
    await expect(page.getByText("Desktop image", { exact: true })).toBeVisible();
    await expect(page.getByText("Mobile image (optional)", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Choose photo" })).toHaveCount(2);
    expect(await page.evaluate(noOverflow), "/admin/banners/new overflow").toBe(0);

    await page.getByRole("link", { name: "Back to home sections" }).click();
    await expect(page).toHaveURL(/\/admin\/home-sections$/);
    await page.waitForLoadState("networkidle");

    // All 4 sections render with their heading inputs, mode switch on product sections.
    const sectionList = page.getByRole("list", { name: "Home sections" });
    await expect(sectionList).toBeVisible();
    for (const sectionName of ["Category tiles", "Featured products", "New arrivals", "On sale"]) {
      await expect(sectionList.getByRole("textbox", { name: `Heading of ${sectionName}` })).toBeVisible();
    }
    await expect(sectionList.getByRole("radiogroup", { name: /How products are chosen/ })).toHaveCount(3);
    await expect(page.getByRole("button", { name: "Save changes" }).first()).toBeVisible();

    expect(errors).toEqual([]);
  });
});

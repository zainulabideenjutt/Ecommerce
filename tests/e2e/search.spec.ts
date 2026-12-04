import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";

// Phase 5: Storefront search — header autocomplete (FR-3.2), /search results by name/SKU/tag,
// responsive filters & sort (FR-3.1, NFR-1), and friendly no-results with popular products (FR-3.3)
// across 375 / 768 / 1280 px viewports.

const noOverflow = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;

const API_ORIGIN = "http://localhost:3000";
const MUTATION_HEADERS = { Origin: API_ORIGIN };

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
  tagIds: number[];
}

function makeUniqueParts(projectName: string): {
  slugTag: string;
  token: string;
  skuCode: string;
} {
  const projCode =
    projectName === "mobile-375"
      ? "m375"
      : projectName === "tablet-768"
        ? "t768"
        : projectName === "desktop-1280"
          ? "d1280"
          : projectName.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 6) || "e2e";
  const ts = Date.now().toString(36).slice(-5);
  const rand = Math.random().toString(36).slice(2, 6);
  const compact = `${projCode}${ts}${rand}`;
  return {
    slugTag: `${projCode}-${ts}-${rand}`,
    token: compact,
    skuCode: compact.toUpperCase(),
  };
}

async function apiJson<T>(
  request: APIRequestContext,
  method: "GET" | "POST" | "PATCH",
  url: string,
  data?: unknown,
): Promise<T> {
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
  const fetchExisting = async () => {
    const { categories } = await apiJson<{ categories: Array<{ id: number; slug: string }> }>(
      request,
      "GET",
      "/api/admin/categories",
    );
    return categories.find((c) => c.slug === "e2e-tests")?.id ?? null;
  };

  const existing = await fetchExisting();
  if (existing !== null) return existing;

  const created = await request.post("/api/admin/categories", {
    data: { name: "E2E tests", slug: "e2e-tests", isActive: false },
    headers: MUTATION_HEADERS,
  });
  if (created.ok()) {
    const body = (await created.json()) as { id: number };
    return body.id;
  }

  // Handle parallel project creation race cleanly.
  const retry = await fetchExisting();
  if (retry !== null) return retry;
  throw new Error(`POST /api/admin/categories (e2e-tests) failed (${created.status()}): ${await created.text()}`);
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
 * Cleans up all created products, categories, brands, and tags so no stray E2E data
 * remains in `.data/store.db`.
 */
async function cleanupFixture(request: APIRequestContext, bag: CleanupBag): Promise<void> {
  const hiddenCatId = bag.productIds.length > 0 ? await getHiddenE2ECategoryId(request).catch(() => null) : null;

  for (const productId of bag.productIds) {
    if (hiddenCatId !== null) {
      await request
        .patch(`/api/admin/products/${productId}`, {
          data: { categoryId: hiddenCatId, brandId: null, tagIds: [] },
          headers: MUTATION_HEADERS,
        })
        .catch(() => {});
    }
    await request.delete(`/api/admin/products/${productId}`, { headers: MUTATION_HEADERS }).catch(() => {});
  }

  for (const categoryId of [...bag.categoryIds].reverse()) {
    const del = await request
      .delete(`/api/admin/categories/${categoryId}`, { headers: MUTATION_HEADERS })
      .catch(() => null);
    if (!del || !del.ok()) {
      await request
        .patch(`/api/admin/categories/${categoryId}`, { data: { isActive: false }, headers: MUTATION_HEADERS })
        .catch(() => {});
    }
  }

  for (const brandId of bag.brandIds) {
    await request.delete(`/api/admin/brands/${brandId}`, { headers: MUTATION_HEADERS }).catch(() => {});
  }

  for (const tagId of bag.tagIds) {
    await request.delete(`/api/admin/tags/${tagId}`, { headers: MUTATION_HEADERS }).catch(() => {});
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

test.describe("Phase 5 storefront search", () => {
  test("header autocomplete ignores 1 char, suggests matches by token & SKU, and navigates to product page (FR-3.2)", async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    const bag: CleanupBag = { productIds: [], categoryIds: [], brandIds: [], tagIds: [] };
    const { slugTag, token, skuCode } = makeUniqueParts(testInfo.project.name);
    const searchToken = `qzr${token}`;
    const dashedSku = `ZW-${skuCode}-01`;
    const tagName = `auttag${token}`;

    try {
      const attrs = await getSeededAttributes(page.request);

      const category = await apiJson<{ id: number; slug: string; name: string }>(
        page.request,
        "POST",
        "/api/admin/categories",
        { name: `E2E AutoCat ${slugTag}`, slug: `e2e-autocat-${slugTag}`, isActive: true },
      );
      bag.categoryIds.push(category.id);

      const tag = await apiJson<{ id: number; slug: string; name: string }>(
        page.request,
        "POST",
        "/api/admin/tags",
        { name: tagName, slug: `e2e-auttag-${slugTag}` },
      );
      bag.tagIds.push(tag.id);

      const targetName = `E2E ${searchToken} Fleece Tracksuit`;
      const targetSlug = `e2e-auto-target-${slugTag}`;
      const targetProduct = await apiJson<{ id: number }>(page.request, "POST", "/api/admin/products", {
        name: targetName,
        slug: targetSlug,
        categoryId: category.id,
        price: 349900, // Rs. 3,499
        status: "published",
        tagIds: [tag.id],
        variants: [
          {
            sku: dashedSku,
            stock: 5,
            optionValueIds: [attrs.sizeMId, attrs.colorBlackId],
          },
        ],
      });
      bag.productIds.push(targetProduct.id);

      const popularProduct = await apiJson<{ id: number }>(page.request, "POST", "/api/admin/products", {
        name: `E2E Popular Fallback ${slugTag}`,
        slug: `e2e-auto-popular-${slugTag}`,
        categoryId: category.id,
        price: 279900, // Rs. 2,799
        status: "published",
        isFeatured: true,
        variants: [
          {
            sku: `ZW-${skuCode}-02`,
            stock: 8,
            optionValueIds: [attrs.sizeLId, attrs.colorNavyId],
          },
        ],
      });
      bag.productIds.push(popularProduct.id);

      await page.goto("/");
      await page.waitForLoadState("networkidle");

      const searchbox = page
        .getByRole("banner")
        .getByRole("searchbox", { name: "Search products" })
        .filter({ visible: true });
      await expect(searchbox).toHaveCount(1);
      await expect(searchbox).toBeVisible();

      // 1-character guard (FR-3.2): typing 1 char must NOT open role="listbox".
      await searchbox.click();
      await searchbox.fill("q");
      await page.waitForTimeout(300);
      await expect(searchbox).toHaveAttribute("aria-expanded", "false");
      await expect(page.getByRole("listbox", { name: "Search suggestions" })).toHaveCount(0);

      // 3+ chars of unique product token: listbox opens with product name & PKR price.
      const prefixQuery = searchToken.slice(0, -1);
      await searchbox.fill(prefixQuery);
      const listbox = page.getByRole("listbox", { name: "Search suggestions" });
      await expect(listbox).toBeVisible();
      const tokenOption = listbox.getByRole("option").filter({ hasText: targetName });
      await expect(tokenOption).toBeVisible();
      await expect(tokenOption).toContainText("Rs. 3,499");
      await expect(listbox.getByRole("link", { name: `View all results for "${prefixQuery}"` })).toBeVisible();

      expect.soft(await page.evaluate(noOverflow), "home page overflow with autocomplete open").toBe(0);

      // Clear search and test dashed SKU autocomplete, then click suggestion -> product detail page.
      await page
        .getByRole("banner")
        .getByRole("button", { name: "Clear search" })
        .filter({ visible: true })
        .click();
      await expect(listbox).toHaveCount(0);

      await searchbox.fill(dashedSku);
      await expect(listbox).toBeVisible();
      const skuOption = listbox.getByRole("option").filter({ hasText: targetName });
      await expect(skuOption).toBeVisible();
      await expect(skuOption).toContainText("Rs. 3,499");

      await skuOption.getByRole("link").click();
      await expect(page).toHaveURL(new RegExp(`/${category.slug}/${targetSlug}$`));
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("heading", { level: 1, name: targetName })).toBeVisible();

      expect(await page.evaluate(noOverflow), "product page overflow after autocomplete navigation").toBe(0);
      expect(errors).toEqual([]);
    } finally {
      await cleanupFixture(page.request, bag);
    }
  });

  test("search page: header submit, sort, responsive filters, SKU & tag search, and no-results popular fallback (FR-3.1, FR-3.3, NFR-1)", async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    const bag: CleanupBag = { productIds: [], categoryIds: [], brandIds: [], tagIds: [] };
    const { slugTag, token, skuCode } = makeUniqueParts(testInfo.project.name);
    const groupToken = `grp${token}`;
    const dashedSku = `ZS-${skuCode}-AA`;
    const uniqueTagName = `tag${token}`;

    try {
      const attrs = await getSeededAttributes(page.request);

      const category = await apiJson<{ id: number; slug: string; name: string }>(
        page.request,
        "POST",
        "/api/admin/categories",
        { name: `E2E SearchCat ${slugTag}`, slug: `e2e-srchcat-${slugTag}`, isActive: true },
      );
      bag.categoryIds.push(category.id);

      const brand = await apiJson<{ id: number; slug: string; name: string }>(
        page.request,
        "POST",
        "/api/admin/brands",
        { name: `ZainSearch ${slugTag}`, slug: `e2e-srchbrand-${slugTag}` },
      );
      bag.brandIds.push(brand.id);

      const tag = await apiJson<{ id: number; slug: string; name: string }>(
        page.request,
        "POST",
        "/api/admin/tags",
        { name: uniqueTagName, slug: `e2e-srchtag-${slugTag}` },
      );
      bag.tagIds.push(tag.id);

      // 3 published products sharing `groupToken`:
      // - Cheapest (Rs. 1,800): Size M, Black, in stock, unique dashed SKU + unique tag
      // - Priciest (Rs. 7,600): Size L, Navy, in stock, featured (also guarantees Popular fallback)
      // - Sold out (Rs. 4,200): Size M, Black, stock 0
      const cheapestName = `E2E ${groupToken} Lite Tracksuit`;
      const cheapest = await apiJson<{ id: number }>(page.request, "POST", "/api/admin/products", {
        name: cheapestName,
        slug: `e2e-srch-lite-${slugTag}`,
        categoryId: category.id,
        brandId: brand.id,
        price: 180000, // Rs. 1,800
        status: "published",
        tagIds: [tag.id],
        variants: [
          { sku: dashedSku, stock: 5, optionValueIds: [attrs.sizeMId, attrs.colorBlackId] },
        ],
      });
      bag.productIds.push(cheapest.id);

      const priciestName = `E2E ${groupToken} Pro Fleece`;
      const priciest = await apiJson<{ id: number }>(page.request, "POST", "/api/admin/products", {
        name: priciestName,
        slug: `e2e-srch-pro-${slugTag}`,
        categoryId: category.id,
        brandId: brand.id,
        price: 760000, // Rs. 7,600
        status: "published",
        isFeatured: true,
        variants: [
          { sku: `ZS-${skuCode}-BB`, stock: 4, optionValueIds: [attrs.sizeLId, attrs.colorNavyId] },
        ],
      });
      bag.productIds.push(priciest.id);

      const soldOutName = `E2E ${groupToken} Soldout Suit`;
      const soldOut = await apiJson<{ id: number }>(page.request, "POST", "/api/admin/products", {
        name: soldOutName,
        slug: `e2e-srch-oos-${slugTag}`,
        categoryId: category.id,
        brandId: brand.id,
        price: 420000, // Rs. 4,200
        status: "published",
        variants: [
          { sku: `ZS-${skuCode}-OO`, stock: 0, optionValueIds: [attrs.sizeMId, attrs.colorBlackId] },
        ],
      });
      bag.productIds.push(soldOut.id);

      // 1. Submit query from header searchbox on `/` -> `/search?q=...`
      await page.goto("/");
      await page.waitForLoadState("networkidle");

      const headerSearchbox = page
        .getByRole("banner")
        .getByRole("searchbox", { name: "Search products" })
        .filter({ visible: true });
      await headerSearchbox.fill(groupToken);
      await headerSearchbox.press("Enter");

      await expect(page).toHaveURL(new RegExp(`/search\\?q=${groupToken}$`));
      await page.waitForLoadState("networkidle");

      await expect(
        page.getByRole("heading", { level: 1, name: `Search results for "${groupToken}"` }),
      ).toBeVisible();
      await expect(page.getByText(`3 results for "${groupToken}"`)).toBeVisible();
      await expect(page.locator("main article")).toHaveCount(3);
      expect.soft(await page.evaluate(noOverflow), "search results initial overflow").toBe(0);

      // 2. Sort: Price Low to High & Price High to Low
      await selectSortOption(page, "Price: Low to High");
      await expect(page).toHaveURL(/sort=price_asc/);
      await expect(page.locator("main article").first()).toContainText(cheapestName);

      await selectSortOption(page, "Price: High to Low");
      await expect(page).toHaveURL(/sort=price_desc/);
      await expect(page.locator("main article").first()).toContainText(priciestName);

      // 3. Responsive filters: mobile bottom sheet (375px), tablet collapsible sidebar (768px), desktop sidebar (1280px)
      const width = page.viewportSize()?.width ?? 1280;

      if (width < 640) {
        await expect(page.locator('aside[aria-label="Filters"]')).toBeHidden();
        await page.getByRole("button", { name: "Filters" }).click();
        const sheet = page.getByRole("dialog");
        await expect(sheet).toBeVisible();

        // Filter by Size L -> matches only priciest (1 result).
        await sheet.getByRole("button", { name: /^L\s*\(1\)$/ }).click();
        await expect(sheet.getByRole("button", { name: /Show results \(1\)/ })).toBeVisible();
        await sheet.getByRole("button", { name: /Show results \(1\)/ }).click();
        await expect(sheet).toBeHidden();

        await expect(page).toHaveURL(/size=l/);
        await expect(page.locator("main article")).toHaveCount(1);
        await expect(page.locator("main article").first()).toContainText(priciestName);

        // Clear all, then verify "In stock only" hides the 0-stock product.
        await page.getByRole("button", { name: "Clear all" }).click();
        await expect(page.locator("main article")).toHaveCount(3);

        await page.getByRole("button", { name: "Filters" }).click();
        await expect(sheet).toBeVisible();
        await sheet.getByRole("switch", { name: "In stock only" }).click();
        await expect(sheet.getByRole("button", { name: /Show results \(2\)/ })).toBeVisible();
        await sheet.getByRole("button", { name: /Show results \(2\)/ }).click();
        await expect(sheet).toBeHidden();

        await expect(page).toHaveURL(/inStock=true/);
        await expect(page.locator("main article")).toHaveCount(2);
        await expect(page.locator("main article").filter({ hasText: soldOutName })).toHaveCount(0);
      } else {
        if (width < 1024) {
          await page.getByRole("button", { name: /Show filters/ }).click();
        }
        const sidebar = page.locator('aside[aria-label="Filters"]:visible');
        await expect(sidebar).toBeVisible();

        // Filter by Size L -> matches only priciest (1 result).
        await sidebar.getByRole("button", { name: /^L\s*\(1\)$/ }).click();
        await expect(page).toHaveURL(/size=l/);
        await expect(page.locator("main article")).toHaveCount(1);
        await expect(page.locator("main article").first()).toContainText(priciestName);

        // Clear all, then toggle "In stock only" -> 2 results, sold-out hidden.
        await sidebar.getByRole("button", { name: "Clear all" }).click();
        await expect(page.locator("main article")).toHaveCount(3);

        await sidebar.getByRole("switch", { name: "In stock only" }).click();
        await expect(page).toHaveURL(/inStock=true/);
        await expect(page.locator("main article")).toHaveCount(2);
        await expect(page.locator("main article").filter({ hasText: soldOutName })).toHaveCount(0);
      }

      expect.soft(await page.evaluate(noOverflow), "search results overflow after filtering").toBe(0);

      // 4. Search by dashed SKU via the /search refinement bar
      const mainSearchbox = page.locator("main").getByRole("searchbox", { name: "Search products" });
      const mainSearchSubmit = page.locator("main").getByRole("button", { name: "Search", exact: true });

      await mainSearchbox.fill(dashedSku);
      await mainSearchSubmit.click();
      await expect(page).toHaveURL(new RegExp(`/search\\?q=${encodeURIComponent(dashedSku)}$`));
      await expect(page.getByText(`1 result for "${dashedSku}"`)).toBeVisible();
      await expect(page.locator("main article")).toHaveCount(1);
      await expect(page.locator("main article").first()).toContainText(cheapestName);

      // 5. Search by tag via the /search refinement bar
      await mainSearchbox.fill(uniqueTagName);
      await mainSearchSubmit.click();
      await expect(page).toHaveURL(new RegExp(`/search\\?q=${encodeURIComponent(uniqueTagName)}$`));
      await expect(page.getByText(`1 result for "${uniqueTagName}"`)).toBeVisible();
      await expect(page.locator("main article")).toHaveCount(1);
      await expect(page.locator("main article").first()).toContainText(cheapestName);

      // 6. Friendly no-results page with "Popular right now" fallback (FR-3.3)
      const missingQuery = "xyznonexistenttoken99999";
      await page.goto(`/search?q=${missingQuery}`);
      await page.waitForLoadState("networkidle");

      await expect(
        page.getByRole("heading", { level: 1, name: `Search results for "${missingQuery}"` }),
      ).toBeVisible();
      await expect(page.getByText(`No results for "${missingQuery}"`, { exact: true })).toBeVisible();
      await expect(
        page.getByText("Check your spelling, try shorter words, or browse our popular tracksuits below."),
      ).toBeVisible();
      await expect(page.getByRole("link", { name: "Back to home" })).toBeVisible();

      const popularSection = page.getByRole("region", { name: "Popular right now" });
      await expect(popularSection).toBeVisible();
      const popularCards = popularSection.locator("article");
      await expect(popularCards.first()).toBeVisible();
      expect(await popularCards.count()).toBeGreaterThan(0);

      expect(await page.evaluate(noOverflow), "no-results page overflow").toBe(0);
      expect(errors).toEqual([]);
    } finally {
      await cleanupFixture(page.request, bag);
    }
  });
});

import { eq, inArray } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { activityLog, banners, products } from "@/server/db/schema";
import { seedAttributes } from "@/server/db/seed/attributes";
import { seedHomeSections } from "@/server/db/seed/home-sections";
import { seedSettings } from "@/server/db/seed/settings";
import { getQueue } from "@/server/queue";
import { jobHandlers } from "@/server/queue/handlers";
import { setStorage } from "@/server/storage";
import type { LocalDiskStorage } from "@/server/storage/local-disk";
import { IMAGE_SIZES } from "@/shared/images";
import type {
  StorefrontBrand,
  StorefrontCategory,
  StorefrontCategoryDetail,
  StorefrontFacets,
  StorefrontHomeData,
  StorefrontProductCard,
  StorefrontProductDetail,
  StorefrontProductListResult,
} from "@/shared/storefront";
import { authed, createUser, ORIGIN, signIn } from "../setup/auth";
import { photo, tempStorage } from "../setup/images";

let admin: string;
let storage: LocalDiskStorage;
let cleanupStorage: () => void;

beforeEach(async () => {
  const db = getDb();
  seedSettings(db);
  seedAttributes(db);
  seedHomeSections(db);

  const temp = tempStorage();
  storage = temp.storage;
  setStorage(storage);
  cleanupStorage = temp.cleanup;

  await createUser("admin");
  admin = await signIn("admin@zainwear.test");
});

afterEach(() => {
  setStorage(undefined);
  cleanupStorage();
});

const adminCall = (cookie: string, method: string, path: string, body?: unknown) =>
  app.request(`/api/admin${path}`, authed(cookie, { method, body: body === undefined ? undefined : JSON.stringify(body) }));

async function expectJson<T>(res: Response, status: number): Promise<T> {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  return (text ? JSON.parse(text) : null) as T;
}

async function uploadBannerImage(
  cookie: string,
  bannerId: number,
  slot: "desktop" | "mobile",
  file: { data: Uint8Array; name: string; type?: string },
) {
  const form = new FormData();
  form.append("file", new File([file.data as BlobPart], file.name, { type: file.type ?? "image/jpeg" }));
  return app.request(`/api/admin/banners/${bannerId}/image?slot=${slot}`, {
    method: "POST",
    body: form,
    headers: { cookie, origin: ORIGIN },
  });
}

async function getOptionIds() {
  const data = await expectJson<{
    attributes: Array<{ slug: string; values: Array<{ id: number; value: string }> }>;
  }>(await adminCall(admin, "GET", "/attributes"), 200);
  const pick = (slug: string) =>
    Object.fromEntries(data.attributes.find((a) => a.slug === slug)!.values.map((v) => [v.value, v.id])) as Record<string, number>;
  return { size: pick("size"), colour: pick("colour") };
}

async function seedCatalogFixture() {
  const opt = await getOptionIds();
  const men = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/categories", { name: "Men", sortOrder: 1 }),
    201,
  );
  const fleece = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/categories", { name: "Fleece", parentId: men.id, sortOrder: 1 }),
    201,
  );
  const summer = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/categories", { name: "Summer", parentId: men.id, sortOrder: 2 }),
    201,
  );
  const inactiveCat = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/categories", { name: "Hidden Cat", isActive: false }),
    201,
  );

  const zain = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/brands", { name: "Zain Wear" }),
    201,
  );
  const north = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/brands", { name: "North Peak" }),
    201,
  );

  const now = Date.now();
  const hour = 3_600_000;

  const p1 = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/products", {
      name: "Winter Pro Fleece",
      categoryId: fleece.id,
      brandId: zain.id,
      price: 500_000,
      salePrice: 380_000,
      saleStartsAt: now - hour,
      saleEndsAt: now + hour,
      status: "published",
      isFeatured: true,
      variants: [
        { sku: "WPF-M-BLK", optionValueIds: [opt.size.M!, opt.colour.Black!], stock: 6 },
        { sku: "WPF-L-NVY", optionValueIds: [opt.size.L!, opt.colour.Navy!], stock: 3 },
      ],
    }),
    201,
  );

  const p2 = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/products", {
      name: "Classic Fleece Hoodie",
      categoryId: fleece.id,
      brandId: zain.id,
      price: 420_000,
      status: "published",
      variants: [{ sku: "CFH-M-GRY", optionValueIds: [opt.size.M!, opt.colour.Grey!], stock: 4 }],
    }),
    201,
  );

  const p3 = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/products", {
      name: "Summer Dry Tracksuit",
      categoryId: summer.id,
      brandId: north.id,
      price: 290_000,
      status: "published",
      variants: [{ sku: "SDT-S-WHT", optionValueIds: [opt.size.S!, opt.colour.White!], stock: 0 }],
    }),
    201,
  );

  const draft = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/products", {
      name: "Secret Draft Tracksuit",
      categoryId: fleece.id,
      brandId: zain.id,
      price: 450_000,
      status: "draft",
      variants: [{ sku: "SDT-DRAFT", stock: 10 }],
    }),
    201,
  );

  await expectJson(
    await adminCall(admin, "POST", "/products", {
      name: "Inactive Category Item",
      categoryId: inactiveCat.id,
      price: 300_000,
      status: "published",
      variants: [{ sku: "ICI-1", stock: 5 }],
    }),
    201,
  );

  // Set deterministic createdAt and soldCount for sort assertions.
  const db = getDb();
  db.update(products).set({ createdAt: now - 3_000, soldCount: 40 }).where(eq(products.id, p1.id)).run();
  db.update(products).set({ createdAt: now - 1_000, soldCount: 80 }).where(eq(products.id, p2.id)).run();
  db.update(products).set({ createdAt: now - 2_000, soldCount: 15 }).where(eq(products.id, p3.id)).run();

  return { men, fleece, summer, inactiveCat, zain, north, p1, p2, p3, draft };
}

describe("public storefront API (FR-1.1, FR-1.2, FR-2.1–2.5, FR-4.1–4.7)", () => {
  it("GET /api/home returns active banners ordered by sortOrder and active populated sections", async () => {
    await seedCatalogFixture();

    await expectJson(await adminCall(admin, "POST", "/banners", { title: "Second Banner", linkUrl: "/men", sortOrder: 2, isActive: true }), 201);
    await expectJson(await adminCall(admin, "POST", "/banners", { title: "First Banner", linkUrl: "/fleece", sortOrder: 0, isActive: true }), 201);
    await expectJson(await adminCall(admin, "POST", "/banners", { title: "Hidden Banner", sortOrder: 1, isActive: false }), 201);
    await expectJson(await adminCall(admin, "POST", "/banners", { title: "No Photo Yet", sortOrder: 3, isActive: true }), 201);
    // Desktop photos for the two that should show; a banner without one stays off the store.
    getDb().update(banners).set({ imageKey: "banners/test.webp" }).where(inArray(banners.title, ["First Banner", "Second Banner", "Hidden Banner"])).run();

    const home = await expectJson<StorefrontHomeData>(await app.request("/api/home"), 200);
    expect(home.banners.map((b) => b.title)).toEqual(["First Banner", "Second Banner"]);
    expect(home.sections.map((s) => s.key)).toEqual(["category_tiles", "featured", "new_arrivals", "on_sale"]);

    const catSection = home.sections.find((s) => s.key === "category_tiles");
    expect(catSection?.key === "category_tiles" && catSection.categories.map((c) => c.slug)).toEqual(["men"]);

    const featured = home.sections.find((s) => s.key === "featured");
    expect(featured?.key === "featured" && featured.products.map((p) => p.slug)).toEqual(["winter-pro-fleece"]);

    const newArrivals = home.sections.find((s) => s.key === "new_arrivals");
    expect(newArrivals?.key === "new_arrivals" && newArrivals.products.map((p) => p.slug)).toEqual([
      "classic-fleece-hoodie",
      "summer-dry-tracksuit",
      "winter-pro-fleece",
    ]);

    const onSale = home.sections.find((s) => s.key === "on_sale");
    expect(onSale?.key === "on_sale" && onSale.products.map((p) => p.slug)).toEqual(["winter-pro-fleece"]);
  });

  it("GET /api/categories, GET /api/categories/:slug (200 & 404), and GET /api/brands", async () => {
    await seedCatalogFixture();

    const { categories } = await expectJson<{ categories: StorefrontCategory[] }>(await app.request("/api/categories"), 200);
    expect(categories.map((c) => c.slug)).toEqual(["men"]);
    expect(categories[0]!.productCount).toBe(3);
    expect(categories[0]!.children?.map((c) => [c.slug, c.productCount])).toEqual([
      ["fleece", 2],
      ["summer", 1],
    ]);

    const detail = await expectJson<StorefrontCategoryDetail>(await app.request("/api/categories/fleece"), 200);
    expect(detail).toMatchObject({ slug: "fleece", productCount: 2, parent: { slug: "men" } });

    const missing = await expectJson<{ error: { code: string } }>(await app.request("/api/categories/no-such-cat"), 404);
    expect(missing.error.code).toBe("NOT_FOUND");
    const inactive = await expectJson<{ error: { code: string } }>(await app.request("/api/categories/hidden-cat"), 404);
    expect(inactive.error.code).toBe("NOT_FOUND");

    const { brands } = await expectJson<{ brands: StorefrontBrand[] }>(await app.request("/api/brands"), 200);
    expect(brands.map((b) => [b.slug, b.productCount])).toEqual([
      ["north-peak", 1],
      ["zain-wear", 2],
    ]);
  });

  it("GET /api/products (filters, sort, pagination) and GET /api/products/facets", async () => {
    await seedCatalogFixture();

    const filtered = await expectJson<StorefrontProductListResult>(
      await app.request("/api/products?category=men&brand=zain-wear,north-peak&inStock=true&min=350000&max=450000&sort=price_asc&page=1&limit=12"),
      200,
    );
    expect(filtered.total).toBe(2);
    expect(filtered.hasMore).toBe(false);
    expect(filtered.items.map((p) => p.slug)).toEqual(["winter-pro-fleece", "classic-fleece-hoodie"]);

    const bestSelling = await expectJson<StorefrontProductListResult>(
      await app.request("/api/products?sort=best_selling&limit=12"),
      200,
    );
    expect(bestSelling.items.map((p) => p.slug)).toEqual([
      "classic-fleece-hoodie",
      "winter-pro-fleece",
      "summer-dry-tracksuit",
    ]);

    const sizeColor = await expectJson<StorefrontProductListResult>(
      await app.request("/api/products?size=l&color=navy"),
      200,
    );
    expect(sizeColor.items.map((p) => p.slug)).toEqual(["winter-pro-fleece"]);

    const onSale = await expectJson<StorefrontProductListResult>(await app.request("/api/products?onSale=true"), 200);
    expect(onSale.items.map((p) => p.slug)).toEqual(["winter-pro-fleece"]);

    // Invalid limit (< 12) rejected with standard 422 error
    const badLimit = await expectJson<{ error: { code: string } }>(await app.request("/api/products?limit=5"), 422);
    expect(badLimit.error.code).toBe("VALIDATION_ERROR");

    const facets = await expectJson<StorefrontFacets>(await app.request("/api/products/facets?category=men"), 200);
    expect(facets.categories.map((c) => [c.slug, c.count])).toEqual([
      ["fleece", 2],
      ["summer", 1],
    ]);
    expect(facets.brands.map((b) => [b.slug, b.count])).toEqual([
      ["north-peak", 1],
      ["zain-wear", 2],
    ]);
    expect(facets.sizes.map((s) => s.slug)).toEqual(["s", "m", "l"]);
    expect(facets.colors.find((c) => c.slug === "black")?.colorHex).toBe("#111111");
    expect(facets.priceRange).toEqual({ min: 290_000, max: 420_000 });
    expect(facets.inStockCount).toBe(2);
  });

  it("GET /api/products/:slug (200 for published, 404 for draft/missing) and GET /api/products/:slug/related", async () => {
    const { p1, p2, p3, draft } = await seedCatalogFixture();

    const detail = await expectJson<StorefrontProductDetail>(await app.request(`/api/products/${p1.slug}`), 200);
    expect(detail).toMatchObject({
      slug: "winter-pro-fleece",
      listPrice: 500_000,
      effectivePrice: 380_000,
      onSale: true,
      discountPercent: 24,
      totalStock: 9,
      inStock: true,
      delivery: { chargeEnabled: false, message: "Free delivery all over Pakistan" },
    });
    expect(detail.variants).toHaveLength(2);
    expect(detail.openParcelText.length).toBeGreaterThan(10);

    expect((await expectJson<{ error: { code: string } }>(await app.request(`/api/products/${draft.slug}`), 404)).error.code).toBe("NOT_FOUND");
    expect((await expectJson<{ error: { code: string } }>(await app.request("/api/products/no-such-product"), 404)).error.code).toBe("NOT_FOUND");

    const { products: related } = await expectJson<{ products: StorefrontProductCard[] }>(
      await app.request(`/api/products/${p1.slug}/related?limit=4`),
      200,
    );
    expect(related.map((p) => p.slug)).toEqual([p2.slug, p3.slug]);
    expect(related.some((p) => p.slug === p1.slug)).toBe(false);
  });
});

describe("admin marketing API — role guards (FR-A8.1, FR-A5.2)", () => {
  it("returns 401 unauthenticated, 403 for customers and for staff without the Banners permission", async () => {
    expect((await app.request("/api/admin/banners")).status).toBe(401);
    expect((await app.request("/api/admin/home-sections")).status).toBe(401);

    const created = await expectJson<{ id: number }>(
      await adminCall(admin, "POST", "/banners", { title: "Hero Slide" }),
      201,
    );

    await createUser("staff", "staff@zainwear.test");
    await createUser("customer", "cust@zainwear.test");
    const staff = await signIn("staff@zainwear.test");
    const customer = await signIn("cust@zainwear.test");

    // Customer cannot access any admin marketing endpoints
    expect((await adminCall(customer, "GET", "/banners")).status).toBe(403);
    expect((await adminCall(customer, "GET", "/home-sections")).status).toBe(403);

    // FR-A8.3: default staff don't have "Banners & home sections"; granted staff do.
    expect((await adminCall(staff, "GET", "/banners")).status).toBe(403);
    expect((await adminCall(staff, "GET", "/home-sections")).status).toBe(403);
    await createUser("staff", "marketer@zainwear.test", ["marketing.storefront"]);
    const marketer = await signIn("marketer@zainwear.test");
    expect((await adminCall(marketer, "GET", "/banners")).status).toBe(200);
    expect((await adminCall(marketer, "GET", `/banners/${created.id}`)).status).toBe(200);
    expect((await adminCall(marketer, "GET", "/home-sections")).status).toBe(200);

    // Staff gets 403 on all mutations
    expect((await adminCall(staff, "POST", "/banners", { title: "Nope" })).status).toBe(403);
    expect((await adminCall(staff, "PATCH", `/banners/${created.id}`, { title: "Nope" })).status).toBe(403);
    expect((await adminCall(staff, "PATCH", "/banners/order", { ids: [created.id] })).status).toBe(403);
    expect((await adminCall(staff, "DELETE", `/banners/${created.id}`)).status).toBe(403);
    expect(
      (await uploadBannerImage(staff, created.id, "desktop", { name: "b.jpg", data: await photo(400, 200) })).status,
    ).toBe(403);
    expect((await adminCall(staff, "DELETE", `/banners/${created.id}/image?slot=desktop`)).status).toBe(403);
    expect(
      (
        await adminCall(staff, "PATCH", "/home-sections", {
          sections: [{ key: "featured", title: "X", isActive: true, sortOrder: 0, itemLimit: 8 }],
        })
      ).status,
    ).toBe(403);
  });
});

describe("admin banners API — CRUD, reorder, image pipeline, activity log (FR-A5.2, NFR-4)", () => {
  it("creates, lists, updates, reorders, processes desktop+mobile WebP images, removes images, and deletes with activity log", async () => {
    // Rejects unsafe javascript: linkUrl (NFR-7)
    const unsafe = await expectJson<{ error: { code: string } }>(
      await adminCall(admin, "POST", "/banners", { title: "Bad", linkUrl: "javascript:alert(1)" }),
      422,
    );
    expect(unsafe.error.code).toBe("VALIDATION_ERROR");

    const b1 = await expectJson<{ id: number; title: string; sortOrder: number }>(
      await adminCall(admin, "POST", "/banners", { title: "Winter Drop", linkUrl: "/men", isActive: true }),
      201,
    );
    const b2 = await expectJson<{ id: number; title: string; sortOrder: number }>(
      await adminCall(admin, "POST", "/banners", { title: "Eid Sale", linkUrl: "https://zainwear.pk/sale", isActive: true }),
      201,
    );
    expect(b2.sortOrder).toBe(b1.sortOrder + 1);

    const listed = await expectJson<{ banners: Array<{ id: number; title: string }> }>(
      await adminCall(admin, "GET", "/banners"),
      200,
    );
    expect(listed.banners.map((b) => b.id)).toEqual([b1.id, b2.id]);

    const updated = await expectJson<{ id: number; title: string; isActive: boolean }>(
      await adminCall(admin, "PATCH", `/banners/${b1.id}`, { title: "Winter Fleece Drop", isActive: false }),
      200,
    );
    expect(updated).toMatchObject({ id: b1.id, title: "Winter Fleece Drop", isActive: false });

    // Reorder (and verify mismatch error)
    const badOrder = await expectJson<{ error: { code: string } }>(
      await adminCall(admin, "PATCH", "/banners/order", { ids: [b1.id] }),
      422,
    );
    expect(badOrder.error.code).toBe("BANNER_ORDER_MISMATCH");

    const reordered = await expectJson<{ banners: Array<{ id: number; sortOrder: number }> }>(
      await adminCall(admin, "PATCH", "/banners/order", { ids: [b2.id, b1.id] }),
      200,
    );
    expect(reordered.banners.map((b) => [b.id, b.sortOrder])).toEqual([
      [b2.id, 0],
      [b1.id, 1],
    ]);

    // Upload desktop & mobile images -> 202 processing -> drain queue -> WebP files exist & keys populated
    const desktopUpload = await uploadBannerImage(admin, b1.id, "desktop", {
      name: "hero-desktop.jpg",
      data: await photo(1920, 700),
    });
    expect(desktopUpload.status).toBe(202);

    const mobileUpload = await uploadBannerImage(admin, b1.id, "mobile", {
      name: "hero-mobile.png",
      data: await photo(768, 900, "png"),
      type: "image/png",
    });
    expect(mobileUpload.status).toBe(202);

    // Non-image rejected
    const fakeUpload = await uploadBannerImage(admin, b1.id, "desktop", {
      name: "bad.jpg",
      data: new TextEncoder().encode("not an image"),
    });
    expect(fakeUpload.status).toBe(422);

    // Drain image.process queue
    await getQueue().process(jobHandlers);

    const withImages = await expectJson<{
      id: number;
      imageKey: string | null;
      mobileImageKey: string | null;
      image: { src: string; srcSet: string } | null;
      mobileImage: { src: string; srcSet: string } | null;
    }>(await adminCall(admin, "GET", `/banners/${b1.id}`), 200);

    expect(withImages.imageKey).toMatch(new RegExp(`^banners/${b1.id}/desktop-`));
    expect(withImages.mobileImageKey).toMatch(new RegExp(`^banners/${b1.id}/mobile-`));
    expect(withImages.image?.src).toBe(`/uploads/${withImages.imageKey}-1280.webp`);
    expect(withImages.mobileImage?.src).toBe(`/uploads/${withImages.mobileImageKey}-768.webp`);

    for (const width of IMAGE_SIZES.banner) {
      const bytes = await storage.get(`${withImages.imageKey}-${width}.webp`);
      expect(bytes, `missing desktop ${width}w WebP`).not.toBeNull();
      expect(bytes!.byteLength).toBeGreaterThan(0);
    }
    for (const width of IMAGE_SIZES.bannerMobile) {
      const bytes = await storage.get(`${withImages.mobileImageKey}-${width}.webp`);
      expect(bytes, `missing mobile ${width}w WebP`).not.toBeNull();
      expect(bytes!.byteLength).toBeGreaterThan(0);
    }

    // Remove desktop & mobile images -> keys cleared and files deleted
    expect((await adminCall(admin, "DELETE", `/banners/${b1.id}/image?slot=desktop`)).status).toBe(204);
    expect((await adminCall(admin, "DELETE", `/banners/${b1.id}/image?slot=mobile`)).status).toBe(204);

    const afterRemove = await expectJson<{ imageKey: string | null; mobileImageKey: string | null }>(
      await adminCall(admin, "GET", `/banners/${b1.id}`),
      200,
    );
    expect(afterRemove.imageKey).toBeNull();
    expect(afterRemove.mobileImageKey).toBeNull();
    for (const width of IMAGE_SIZES.banner) {
      expect(await storage.get(`${withImages.imageKey}-${width}.webp`)).toBeNull();
    }
    for (const width of IMAGE_SIZES.bannerMobile) {
      expect(await storage.get(`${withImages.mobileImageKey}-${width}.webp`)).toBeNull();
    }

    // Delete banner -> 204 & subsequent 404
    expect((await adminCall(admin, "DELETE", `/banners/${b1.id}`)).status).toBe(204);
    expect((await adminCall(admin, "GET", `/banners/${b1.id}`)).status).toBe(404);

    const actions = getDb().select().from(activityLog).all().map((l) => l.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        "banner.create",
        "banner.update",
        "banner.reorder",
        "banner.image_set",
        "banner.image_remove",
        "banner.delete",
      ]),
    );
  });
});

describe("admin home sections API (FR-1.2, FR-A5.2)", () => {
  it("lists seeded 4 sections, updates order/titles/toggles/itemLimit, reflects in GET /api/home, and logs activity", async () => {
    await seedCatalogFixture();

    const initial = await expectJson<{
      sections: Array<{ key: string; title: string; isActive: boolean; sortOrder: number; itemLimit: number }>;
    }>(await adminCall(admin, "GET", "/home-sections"), 200);
    expect(initial.sections.map((s) => s.key)).toEqual(["category_tiles", "featured", "new_arrivals", "on_sale"]);
    expect(initial.sections).toHaveLength(4);

    // Duplicate section keys or out-of-range itemLimit rejected with 422
    const dupErr = await expectJson<{ error: { code: string } }>(
      await adminCall(admin, "PATCH", "/home-sections", {
        sections: [
          { key: "featured", title: "A", isActive: true, sortOrder: 0, itemLimit: 8 },
          { key: "featured", title: "B", isActive: true, sortOrder: 1, itemLimit: 8 },
        ],
      }),
      422,
    );
    expect(dupErr.error.code).toBe("VALIDATION_ERROR");

    const updated = await expectJson<{
      sections: Array<{ key: string; title: string; isActive: boolean; sortOrder: number; itemLimit: number }>;
    }>(
      await adminCall(admin, "PATCH", "/home-sections", {
        sections: [
          { key: "on_sale", title: "Flash Deals", isActive: true, sortOrder: 0, itemLimit: 4 },
          { key: "category_tiles", title: "Browse Categories", isActive: true, sortOrder: 1, itemLimit: 6 },
          { key: "featured", title: "Staff Picks", isActive: false, sortOrder: 2, itemLimit: 12 },
          { key: "new_arrivals", title: "Just Dropped", isActive: true, sortOrder: 3, itemLimit: 12 },
        ],
      }),
      200,
    );

    expect(updated.sections.map((s) => [s.key, s.title, s.isActive, s.sortOrder, s.itemLimit])).toEqual([
      ["on_sale", "Flash Deals", true, 0, 4],
      ["category_tiles", "Browse Categories", true, 1, 6],
      ["featured", "Staff Picks", false, 2, 12],
      ["new_arrivals", "Just Dropped", true, 3, 12],
    ]);

    // Public GET /api/home reflects updated order, titles, itemLimits, and omits inactive "featured"
    const home = await expectJson<StorefrontHomeData>(await app.request("/api/home"), 200);
    expect(home.sections.map((s) => [s.key, s.title, s.itemLimit])).toEqual([
      ["on_sale", "Flash Deals", 4],
      ["category_tiles", "Browse Categories", 6],
      ["new_arrivals", "Just Dropped", 12],
    ]);

    const actions = getDb().select().from(activityLog).all().map((l) => l.action);
    expect(actions).toContain("home_sections.update");
  });
});

describe("admin home sections hand-picked products (FR-A5.2)", () => {
  type Row = {
    key: string;
    mode: string;
    productIds: number[];
    picks: Array<{ id: number; visible: boolean }>;
    preview: Array<{ id: number }>;
  };
  const base = [
    { key: "category_tiles", title: "Shop by category", isActive: true, sortOrder: 0, itemLimit: 8 },
    { key: "featured", title: "Featured", isActive: true, sortOrder: 1, itemLimit: 8 },
    { key: "new_arrivals", title: "New arrivals", isActive: true, sortOrder: 2, itemLimit: 8 },
    { key: "on_sale", title: "On sale", isActive: true, sortOrder: 3, itemLimit: 8 },
  ];

  it("shows picked products in order, hides drafts on the store, keeps picks when switched back to automatic", async () => {
    const { p1, p2, p3, draft } = await seedCatalogFixture();

    // Manual needs at least one product; category tiles can't be hand-picked.
    const empty = await expectJson<{ error: { code: string } }>(
      await adminCall(admin, "PATCH", "/home-sections", {
        sections: base.map((s) => (s.key === "new_arrivals" ? { ...s, mode: "manual", productIds: [] } : s)),
      }),
      422,
    );
    expect(empty.error.code).toBe("VALIDATION_ERROR");
    expect(
      (await adminCall(admin, "PATCH", "/home-sections", {
        sections: base.map((s) => (s.key === "category_tiles" ? { ...s, mode: "manual", productIds: [p1.id] } : s)),
      })).status,
    ).toBe(422);
    // Unknown product id is refused.
    expect(
      (await adminCall(admin, "PATCH", "/home-sections", {
        sections: base.map((s) => (s.key === "featured" ? { ...s, mode: "manual", productIds: [999999] } : s)),
      })).status,
    ).toBe(422);

    const picked = [p3.id, draft.id, p1.id];
    const saved = await expectJson<{ sections: Row[] }>(
      await adminCall(admin, "PATCH", "/home-sections", {
        sections: base.map((s) => (s.key === "new_arrivals" ? { ...s, mode: "manual", productIds: picked } : s)),
      }),
      200,
    );
    const na = saved.sections.find((s) => s.key === "new_arrivals")!;
    expect(na.mode).toBe("manual");
    expect(na.productIds).toEqual(picked);
    expect(na.picks.map((p) => [p.id, p.visible])).toEqual([
      [p3.id, true],
      [draft.id, false],
      [p1.id, true],
    ]);
    // Admin preview = what the store shows: draft skipped, order kept.
    expect(na.preview.map((p) => p.id)).toEqual([p3.id, p1.id]);

    const home = await expectJson<StorefrontHomeData>(await app.request("/api/home"), 200);
    const homeNa = home.sections.find((s) => s.key === "new_arrivals");
    expect(homeNa && "products" in homeNa ? homeNa.products.map((p) => p.id) : null).toEqual([p3.id, p1.id]);

    // Back to automatic: store shows newest again, picks are remembered.
    const auto = await expectJson<{ sections: Row[] }>(
      await adminCall(admin, "PATCH", "/home-sections", {
        sections: base.map((s) => (s.key === "new_arrivals" ? { ...s, mode: "auto", productIds: picked } : s)),
      }),
      200,
    );
    const naAuto = auto.sections.find((s) => s.key === "new_arrivals")!;
    expect(naAuto.mode).toBe("auto");
    expect(naAuto.productIds).toEqual(picked);
    expect(naAuto.preview.map((p) => p.id)).toContain(p2.id);
  });
});

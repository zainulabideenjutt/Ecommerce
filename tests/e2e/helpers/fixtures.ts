import type { APIRequestContext } from "@playwright/test";
import sharpModule from "sharp";

export const MUTATION_HEADERS = { Origin: "http://localhost:3000" } as const;

type SharpFactory = (opts: {
  create: { width: number; height: number; channels: 3; background: string };
}) => {
  jpeg(): { toBuffer(): Promise<Buffer> };
};

export async function createSolidJpeg(
  background = "#18181b",
  width = 800,
  height = 1000,
): Promise<Buffer> {
  return (sharpModule as unknown as SharpFactory)({
    create: { width, height, channels: 3, background },
  })
    .jpeg()
    .toBuffer();
}

export async function apiJson<T>(
  request: APIRequestContext,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  url: string,
  data?: unknown,
): Promise<T> {
  const res =
    method === "GET"
      ? await request.get(url)
      : method === "DELETE"
        ? await request.delete(url, { headers: MUTATION_HEADERS })
        : method === "POST"
          ? await request.post(url, { data, headers: MUTATION_HEADERS })
          : method === "PUT"
            ? await request.put(url, { data, headers: MUTATION_HEADERS })
            : await request.patch(url, { data, headers: MUTATION_HEADERS });

  if (!res.ok()) {
    throw new Error(`${method} ${url} failed (${res.status()}): ${await res.text()}`);
  }
  if (res.status() === 204) return undefined as T;
  return (await res.json()) as T;
}

export async function getHiddenE2ECategoryId(admin: APIRequestContext): Promise<number> {
  const { categories } = await apiJson<{ categories: Array<{ id: number; slug: string }> }>(
    admin,
    "GET",
    "/api/admin/categories",
  );
  const existing = categories.find((c) => c.slug === "e2e-tests");
  if (existing) return existing.id;

  const res = await admin.post("/api/admin/categories", {
    data: { name: "E2E tests", slug: "e2e-tests", isActive: false },
    headers: MUTATION_HEADERS,
  });
  if (res.ok()) {
    return ((await res.json()) as { id: number }).id;
  }
  const raced = (
    await apiJson<{ categories: Array<{ id: number; slug: string }> }>(
      admin,
      "GET",
      "/api/admin/categories",
    )
  ).categories.find((c) => c.slug === "e2e-tests");
  if (!raced) {
    throw new Error(`Could not create e2e-tests category (${res.status()}): ${await res.text()}`);
  }
  return raced.id;
}

export interface SeededAttributes {
  sizeMId: number;
  sizeLId: number;
  sizeXLId: number;
  colorBlackId: number;
  colorNavyId: number;
}

export async function getSeededAttributes(admin: APIRequestContext): Promise<SeededAttributes> {
  const { attributes } = await apiJson<{
    attributes: Array<{
      id: number;
      slug: string;
      kind: string;
      values: Array<{ id: number; slug: string; value: string }>;
    }>;
  }>(admin, "GET", "/api/admin/attributes");

  const sizeAttr =
    attributes.find((a) => a.slug === "size") ?? attributes.find((a) => a.kind === "size");
  const colorAttr =
    attributes.find((a) => a.slug === "colour") ?? attributes.find((a) => a.kind === "color");

  const sizeM = sizeAttr?.values.find((v) => v.slug === "m");
  const sizeL = sizeAttr?.values.find((v) => v.slug === "l");
  const sizeXL = sizeAttr?.values.find((v) => v.slug === "xl") ?? sizeL;
  const colorBlack = colorAttr?.values.find((v) => v.slug === "black");
  const colorNavy = colorAttr?.values.find((v) => v.slug === "navy");

  if (!sizeM || !sizeL || !sizeXL || !colorBlack || !colorNavy) {
    throw new Error("Expected seeded Size (M, L) and Colour (Black, Navy) attribute values.");
  }

  return {
    sizeMId: sizeM.id,
    sizeLId: sizeL.id,
    sizeXLId: sizeXL.id,
    colorBlackId: colorBlack.id,
    colorNavyId: colorNavy.id,
  };
}

export interface CleanupCatalogBag {
  productIds: number[];
  categoryIds: number[];
  brandIds: number[];
  tagIds: number[];
  couponIds: number[];
}

export function createEmptyCleanupBag(): CleanupCatalogBag {
  return { productIds: [], categoryIds: [], brandIds: [], tagIds: [], couponIds: [] };
}

export interface SeedProductOptions {
  categoryId?: number;
  brandId?: number | null;
  tagIds?: number[];
  name?: string;
  slug?: string;
  price?: number;
  salePrice?: number | null;
  saleStartsAt?: number | null;
  saleEndsAt?: number | null;
  isFeatured?: boolean;
  codDisabled?: boolean;
  status?: "published" | "draft" | "hidden";
  imageCount?: number;
  withSizeAndColorVariants?: boolean;
  primaryStock?: number;
  secondaryStock?: number;
}

export interface SeededProduct {
  id: number;
  name: string;
  slug: string;
  categoryId: number;
  categorySlug: string;
  brandId: number | null;
  tagId: number | null;
  variants: Array<{ id: number; sku: string; stock: number }>;
  url: string;
}

export interface SeededCatalogFixture {
  bag: CleanupCatalogBag;
  categoryId: number;
  categorySlug: string;
  brandId: number;
  tagId: number;
  product: SeededProduct;
}

export async function uploadProductImages(
  admin: APIRequestContext,
  productId: number,
  count = 2,
): Promise<void> {
  const palette = ["#18181b", "#0f766e", "#b45309", "#3f3f46", "#0369a1"];
  for (let i = 0; i < count; i++) {
    const buffer = await createSolidJpeg(palette[i % palette.length]!);
    const res = await admin.post(`/api/admin/products/${productId}/images`, {
      headers: MUTATION_HEADERS,
      multipart: {
        files: {
          name: `photo-${i + 1}.jpg`,
          mimeType: "image/jpeg",
          buffer,
        },
      },
    });
    if (!res.ok()) {
      throw new Error(`Upload image failed (${res.status()}): ${await res.text()}`);
    }
  }

  const deadline = Date.now() + 20_000;
  while (Date.now() <= deadline) {
    const { images } = await apiJson<{ images: Array<{ status: string }> }>(
      admin,
      "GET",
      `/api/admin/products/${productId}/images`,
    );
    if (images.length >= count && images.every((img) => img.status === "ready")) {
      return;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
}

export async function seedCatalogFixture(
  admin: APIRequestContext,
  prefix: string,
  opts: SeedProductOptions = {},
): Promise<SeededCatalogFixture> {
  const bag = createEmptyCleanupBag();
  const safe = prefix.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 12);
  const uniq = `${safe}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const skuPrefix = uniq.toUpperCase().replace(/[^A-Z0-9]+/g, "");

  let categoryId = opts.categoryId;
  let categorySlug = "";
  if (!categoryId) {
    const cat = await apiJson<{ id: number; slug: string }>(admin, "POST", "/api/admin/categories", {
      name: `E2E Cat ${uniq}`,
      slug: `e2e-cat-${uniq}`,
      isActive: true,
    });
    categoryId = cat.id;
    categorySlug = cat.slug;
    bag.categoryIds.push(cat.id);
  } else {
    const { categories } = await apiJson<{ categories: Array<{ id: number; slug: string }> }>(
      admin,
      "GET",
      "/api/admin/categories",
    );
    categorySlug = categories.find((c) => c.id === categoryId)?.slug ?? "e2e-tests";
  }

  let brandId = opts.brandId ?? null;
  if (opts.brandId === undefined) {
    const brand = await apiJson<{ id: number }>(admin, "POST", "/api/admin/brands", {
      name: `E2E Brand ${uniq}`,
      slug: `e2e-brand-${uniq}`,
    });
    brandId = brand.id;
    bag.brandIds.push(brand.id);
  }

  let tagId: number | null = null;
  const tagIds = opts.tagIds ? [...opts.tagIds] : [];
  if (tagIds.length === 0) {
    const tag = await apiJson<{ id: number }>(admin, "POST", "/api/admin/tags", {
      name: `E2E Tag ${uniq}`,
      slug: `e2e-tag-${uniq}`,
    });
    tagId = tag.id;
    tagIds.push(tag.id);
    bag.tagIds.push(tag.id);
  }

  const primaryStock = opts.primaryStock ?? 6;
  const secondaryStock = opts.secondaryStock ?? 4;
  let variants: Array<{
    sku: string;
    stock: number;
    optionValueIds?: number[];
    isActive?: boolean;
  }>;

  if (opts.withSizeAndColorVariants) {
    const attrs = await getSeededAttributes(admin);
    variants = [
      {
        sku: `${skuPrefix}-BLK-M`,
        stock: primaryStock,
        optionValueIds: [attrs.colorBlackId, attrs.sizeMId],
      },
      {
        sku: `${skuPrefix}-NVY-L`,
        stock: secondaryStock,
        optionValueIds: [attrs.colorNavyId, attrs.sizeLId],
      },
      {
        sku: `${skuPrefix}-BLK-XL`,
        stock: 0,
        optionValueIds: [attrs.colorBlackId, attrs.sizeXLId],
      },
    ];
  } else {
    variants = [{ sku: `${skuPrefix}-STD`, stock: primaryStock }];
  }

  const productName = opts.name ?? `Zain E2E Tracksuit ${uniq}`;
  const productSlug = opts.slug ?? `zain-e2e-tracksuit-${uniq}`;
  const created = await apiJson<{
    id: number;
    name: string;
    slug: string;
    variants: Array<{ id: number; sku: string; stock: number }>;
  }>(admin, "POST", "/api/admin/products", {
    name: productName,
    slug: productSlug,
    descriptionHtml: `<p>Authentic Zain Wear fleece tracksuit ${uniq}.</p>`,
    specifications: [
      { label: "Fabric", value: "320 GSM Cotton Fleece" },
      { label: "Fit", value: "Athletic tapered" },
    ],
    categoryId,
    brandId,
    tagIds,
    price: opts.price ?? 499_900,
    salePrice: opts.salePrice ?? null,
    saleStartsAt: opts.saleStartsAt ?? null,
    saleEndsAt: opts.saleEndsAt ?? null,
    isFeatured: opts.isFeatured ?? true,
    codDisabled: opts.codDisabled ?? false,
    status: opts.status ?? "published",
    variants,
  });
  bag.productIds.push(created.id);

  const imageCount = opts.imageCount ?? 2;
  if (imageCount > 0) {
    await uploadProductImages(admin, created.id, imageCount);
  }

  return {
    bag,
    categoryId,
    categorySlug,
    brandId: brandId ?? 0,
    tagId: tagId ?? 0,
    product: {
      id: created.id,
      name: created.name,
      slug: created.slug,
      categoryId,
      categorySlug,
      brandId,
      tagId,
      variants: created.variants,
      url: `/${categorySlug}/${created.slug}`,
    },
  };
}

export interface SeedCouponInput {
  code: string;
  type: "percent" | "fixed";
  value: number;
  minOrderPaisa?: number;
  maxDiscountPaisa?: number | null;
  usageLimit?: number | null;
  perCustomerLimit?: number | null;
  appliesTo?: "all" | "products" | "categories";
  productIds?: number[];
  categoryIds?: number[];
  startsAt?: number | null;
  endsAt?: number | null;
  isActive?: boolean;
}

export async function seedCoupon(
  admin: APIRequestContext,
  input: SeedCouponInput,
  bag?: CleanupCatalogBag,
): Promise<{ id: number; code: string }> {
  const created = await apiJson<{ id: number; code: string }>(
    admin,
    "POST",
    "/api/admin/coupons",
    input,
  );
  bag?.couponIds.push(created.id);
  return created;
}

export async function cleanupCatalogFixture(
  admin: APIRequestContext,
  bag: CleanupCatalogBag,
): Promise<void> {
  const hiddenCatId =
    bag.productIds.length > 0 ? await getHiddenE2ECategoryId(admin).catch(() => null) : null;

  for (const productId of bag.productIds) {
    if (hiddenCatId !== null) {
      await admin
        .patch(`/api/admin/products/${productId}`, {
          data: { categoryId: hiddenCatId },
          headers: MUTATION_HEADERS,
        })
        .catch(() => {});
    }
    await admin
      .delete(`/api/admin/products/${productId}`, { headers: MUTATION_HEADERS })
      .catch(() => {});
  }

  for (const categoryId of [...bag.categoryIds].reverse()) {
    const del = await admin
      .delete(`/api/admin/categories/${categoryId}`, { headers: MUTATION_HEADERS })
      .catch(() => null);
    if (!del || !del.ok()) {
      await admin
        .patch(`/api/admin/categories/${categoryId}`, {
          data: { isActive: false },
          headers: MUTATION_HEADERS,
        })
        .catch(() => {});
    }
  }

  for (const brandId of bag.brandIds) {
    await admin
      .delete(`/api/admin/brands/${brandId}`, { headers: MUTATION_HEADERS })
      .catch(() => {});
  }

  for (const tagId of bag.tagIds) {
    await admin.delete(`/api/admin/tags/${tagId}`, { headers: MUTATION_HEADERS }).catch(() => {});
  }

  for (const couponId of bag.couponIds) {
    await admin
      .delete(`/api/admin/coupons/${couponId}`, { headers: MUTATION_HEADERS })
      .catch(() => {});
  }
}

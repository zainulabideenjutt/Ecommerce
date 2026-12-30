import { randomBytes } from "node:crypto";
import { and, asc, count, eq, isNull, max } from "drizzle-orm";
import { detectImageType, imageContentType, readImageDimensions, stripImageMetadata, type ImageExt } from "../lib/image-bytes";
import {
  IMAGE_SIZES,
  PRODUCT_MAX_IMAGES,
  UPLOAD_MAX_BYTES,
  UPLOAD_MAX_FILES,
  imageSources,
  type ImageTarget,
} from "@/shared/images";
import { REVIEW_PHOTO_SIZES } from "@/shared/reviews";
import type { Conn, DB } from "../db/client";
import { banners, brands, categories, productImages, products, returnRequests, reviews, sizeGuides } from "../db/schema";
import { AppError, notFound, validationError } from "../lib/errors";
import type { BannerImageSlot } from "@/shared/storefront";
import { getQueue, type Queue } from "../queue";
import { drainSoon } from "../queue/drain";
import { getImageResizer, getStorage, type Storage } from "../storage";
import { logActivity, type Actor } from "./activity-log";
import { getSetting, setSettings } from "./settings";

// Photo uploads (FR-A2.1, FR-A2.6, NFR-4). The request only checks the file, stores the
// original and enqueues image.process; the job writes the WebP sizes.

export interface UploadFile {
  name: string;
  data: Uint8Array;
  /** Optional browser-generated WebP bytes keyed by target srcset width. */
  variants?: Record<number, Uint8Array>;
}

export interface ImageDeps {
  storage?: Storage;
  queue?: Queue;
}

interface Meta {
  ipAddress?: string | null;
}

export type ImageJobPayload =
  | { target: "product"; id: number; variantWidths?: number[] }
  | { target: "returnPhoto"; id: number; originalKey: string; storageKey: string }
  | { target: "reviewPhoto"; id: number; originalKey: string; storageKey: string }
  | {
      target: "category" | "brand" | "banner" | "bannerMobile" | "logo" | "sizeGuide";
      id: number;
      originalKey: string;
      storageKey: string;
      variantWidths?: number[];
    };

function variantTempKey(originalKey: string, width: number): string {
  return `${originalKey}.w${width}.webp`;
}

async function storeVariants(storage: Storage, originalKey: string, variants?: Record<number, Uint8Array>): Promise<number[]> {
  if (!variants) return [];
  const saved: number[] = [];
  for (const [rawWidth, bytes] of Object.entries(variants)) {
    const width = Number(rawWidth);
    if (!Number.isInteger(width) || width <= 0 || bytes.byteLength > UPLOAD_MAX_BYTES) continue;
    if (!detectImageType(bytes)) continue;
    await storage.put(variantTempKey(originalKey, width), bytes);
    saved.push(width);
  }
  return saved;
}

async function loadVariants(storage: Storage, originalKey: string, widths?: number[]): Promise<{ map: Map<number, Uint8Array>; tempKeys: string[] }> {
  const map = new Map<number, Uint8Array>();
  const tempKeys: string[] = [];
  if (!widths || widths.length === 0) return { map, tempKeys };
  for (const width of widths) {
    const key = variantTempKey(originalKey, width);
    tempKeys.push(key);
    const data = await storage.get(key);
    if (data) map.set(width, data);
  }
  return { map, tempKeys };
}

export { detectImageType };
type Ext = ImageExt;

function checkFiles(files: UploadFile[], room = UPLOAD_MAX_FILES): Ext[] {
  if (files.length === 0) throw validationError({ files: ["Choose at least one photo."] });
  if (files.length > Math.min(room, UPLOAD_MAX_FILES)) {
    throw validationError({ files: [`You can add ${Math.max(0, Math.min(room, UPLOAD_MAX_FILES))} more photo(s).`] });
  }
  return files.map((f) => {
    if (f.data.byteLength > UPLOAD_MAX_BYTES) {
      throw validationError({ files: [`${f.name} is larger than ${UPLOAD_MAX_BYTES / 1024 / 1024} MB.`] });
    }
    const ext = detectImageType(f.data);
    if (!ext) throw validationError({ files: [`${f.name} isn't a JPG, PNG, WebP or AVIF photo.`] });
    return ext;
  });
}

const newName = () => randomBytes(8).toString("hex");

function sizeKeys(target: ImageTarget, storageKey: string) {
  return IMAGE_SIZES[target].map((w) => `${storageKey}-${w}.webp`);
}

async function removeFiles(storage: Storage, keys: string[]) {
  await Promise.all(keys.map((k) => storage.delete(k)));
}

// ── Product photos ──────────────────────────────────────────────────────────

export type ProductImageRow = typeof productImages.$inferSelect & { src: string | null; srcSet: string | null };

export function listProductImages(conn: Conn, productId: number): ProductImageRow[] {
  return conn
    .select()
    .from(productImages)
    .where(eq(productImages.productId, productId))
    .orderBy(asc(productImages.sortOrder), asc(productImages.id))
    .all()
    .map((img) => {
      const urls = img.status === "ready" ? imageSources(img.storageKey) : null;
      return { ...img, src: urls?.src ?? null, srcSet: urls?.srcSet ?? null };
    });
}

function liveProduct(conn: Conn, productId: number) {
  const row = conn
    .select({ id: products.id, name: products.name })
    .from(products)
    .where(and(eq(products.id, productId), isNull(products.deletedAt)))
    .get();
  if (!row) throw notFound("That product doesn't exist.");
  return row;
}

export async function addProductImages(
  db: DB,
  actor: Actor,
  productId: number,
  files: UploadFile[],
  meta: Meta = {},
  deps: ImageDeps = {},
): Promise<ProductImageRow[]> {
  const storage = deps.storage ?? getStorage();
  const queue = deps.queue ?? getQueue();
  const product = liveProduct(db, productId);
  const existing = db.select({ n: count() }).from(productImages).where(eq(productImages.productId, productId)).get()?.n ?? 0;
  const room = PRODUCT_MAX_IMAGES - existing;
  if (room <= 0) throw validationError({ files: [`A product can have up to ${PRODUCT_MAX_IMAGES} photos.`] });
  const exts = checkFiles(files, room);

  const stored = await Promise.all(
    files.map(async (file, i) => {
      const name = newName();
      const originalKey = `originals/products/${productId}/${name}.${exts[i]}`;
      await storage.put(originalKey, file.data);
      const variantWidths = await storeVariants(storage, originalKey, file.variants);
      return { originalKey, storageKey: `products/${productId}/${name}`, variantWidths };
    }),
  );

  const now = Date.now();
  const ids = db.transaction((tx) => {
    const last = tx.select({ m: max(productImages.sortOrder) }).from(productImages).where(eq(productImages.productId, productId)).get()?.m ?? -1;
    const rows = stored.map((s, i) =>
      tx
        .insert(productImages)
        .values({ productId, originalKey: s.originalKey, storageKey: s.storageKey, status: "processing", sortOrder: last + 1 + i, createdAt: now, updatedAt: now })
        .returning({ id: productImages.id })
        .get(),
    );
    logActivity(tx, actor, {
      action: "product.images_add",
      entityType: "product",
      entityId: String(productId),
      meta: { name: product.name, count: rows.length },
      ipAddress: meta.ipAddress,
    });
    return rows.map((r, i) => ({ id: r.id, variantWidths: stored[i]!.variantWidths }));
  });

  for (const item of ids) {
    await queue.enqueue<ImageJobPayload>("image.process", {
      target: "product",
      id: item.id,
      ...(item.variantWidths.length > 0 ? { variantWidths: item.variantWidths } : {}),
    });
  }
  drainSoon();
  return listProductImages(db, productId);
}

export function reorderProductImages(db: DB, actor: Actor, productId: number, ids: number[], meta: Meta = {}): ProductImageRow[] {
  return db.transaction((tx) => {
    liveProduct(tx, productId);
    const current = tx.select({ id: productImages.id }).from(productImages).where(eq(productImages.productId, productId)).all();
    const same = current.length === ids.length && new Set(ids).size === ids.length && current.every((c) => ids.includes(c.id));
    if (!same) throw new AppError(422, "IMAGE_ORDER_MISMATCH", "The photo list changed. Reload the page and try again.");
    ids.forEach((id, sortOrder) => {
      tx.update(productImages).set({ sortOrder, updatedAt: Date.now() }).where(eq(productImages.id, id)).run();
    });
    logActivity(tx, actor, { action: "product.images_reorder", entityType: "product", entityId: String(productId), ipAddress: meta.ipAddress });
    return listProductImages(tx, productId);
  });
}

export async function deleteProductImage(db: DB, actor: Actor, imageId: number, meta: Meta = {}, deps: ImageDeps = {}) {
  const storage = deps.storage ?? getStorage();
  const row = db.select().from(productImages).where(eq(productImages.id, imageId)).get();
  if (!row) throw notFound("That photo doesn't exist.");
  db.transaction((tx) => {
    tx.delete(productImages).where(eq(productImages.id, imageId)).run();
    logActivity(tx, actor, {
      action: "product.image_delete",
      entityType: "product",
      entityId: String(row.productId),
      meta: { imageId },
      ipAddress: meta.ipAddress,
    });
  });
  await removeFiles(storage, [row.originalKey, ...sizeKeys("product", row.storageKey)]);
}

/** Copies a product's photos to another product (duplicate). The copies are re-processed. */
export async function copyProductImages(db: DB, fromId: number, toId: number, deps: ImageDeps = {}) {
  const storage = deps.storage ?? getStorage();
  const queue = deps.queue ?? getQueue();
  const now = Date.now();
  for (const img of listProductImages(db, fromId)) {
    const data = await storage.get(img.originalKey);
    if (!data) continue;
    const name = newName();
    const ext = img.originalKey.split(".").pop();
    const originalKey = `originals/products/${toId}/${name}.${ext}`;
    await storage.put(originalKey, data);
    const row = db
      .insert(productImages)
      .values({
        productId: toId,
        storageKey: `products/${toId}/${name}`,
        originalKey,
        status: "processing",
        alt: img.alt,
        sortOrder: img.sortOrder,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: productImages.id })
      .get();
    await queue.enqueue<ImageJobPayload>("image.process", { target: "product", id: row.id });
  }
  drainSoon();
}

// ── Category image, brand logo, and banner images ───────────────────────────

type SingleTarget = "category" | "brand" | "banner" | "bannerMobile" | "logo" | "sizeGuide";

const SINGLE_FOLDER: Record<SingleTarget, string> = {
  category: "categories",
  brand: "brands",
  banner: "banners",
  bannerMobile: "banners",
  logo: "store",
  sizeGuide: "size-guides",
};

async function storeSingle(target: SingleTarget, id: number, file: UploadFile, deps: ImageDeps, prefix = "") {
  const storage = deps.storage ?? getStorage();
  const queue = deps.queue ?? getQueue();
  const [ext] = checkFiles([file], 1);
  const name = `${prefix}${newName()}`;
  const folder = SINGLE_FOLDER[target];
  const originalKey = `originals/${folder}/${id}/${name}.${ext}`;
  await storage.put(originalKey, file.data);
  const variantWidths = await storeVariants(storage, originalKey, file.variants);
  await queue.enqueue<ImageJobPayload>("image.process", {
    target,
    id,
    originalKey,
    storageKey: `${folder}/${id}/${name}`,
    ...(variantWidths.length > 0 ? { variantWidths } : {}),
  });
  drainSoon();
}

/** Store logo (FR-A6.2): the job saves the key to the "store.logo_key" setting. */
export async function uploadStoreLogo(file: UploadFile, deps: ImageDeps = {}) {
  await storeSingle("logo", 0, file, deps, "logo-");
}

/** Deletes the WebP sizes of a store logo that is no longer used. */
export async function deleteStoreLogoFiles(key: string, deps: ImageDeps = {}) {
  await removeFiles(deps.storage ?? getStorage(), sizeKeys("logo", key));
}

export async function setCategoryImage(db: DB, actor: Actor, categoryId: number, file: UploadFile, meta: Meta = {}, deps: ImageDeps = {}) {
  const cat = db.select({ id: categories.id, name: categories.name }).from(categories).where(eq(categories.id, categoryId)).get();
  if (!cat) throw notFound("That category doesn't exist.");
  await storeSingle("category", categoryId, file, deps);
  logActivity(db, actor, { action: "category.image_set", entityType: "category", entityId: String(categoryId), meta: { name: cat.name }, ipAddress: meta.ipAddress });
}

export async function setBrandLogo(db: DB, actor: Actor, brandId: number, file: UploadFile, meta: Meta = {}, deps: ImageDeps = {}) {
  const brand = db.select({ id: brands.id, name: brands.name }).from(brands).where(eq(brands.id, brandId)).get();
  if (!brand) throw notFound("That brand doesn't exist.");
  await storeSingle("brand", brandId, file, deps);
  logActivity(db, actor, { action: "brand.logo_set", entityType: "brand", entityId: String(brandId), meta: { name: brand.name }, ipAddress: meta.ipAddress });
}

export async function removeCategoryImage(db: DB, actor: Actor, categoryId: number, meta: Meta = {}, deps: ImageDeps = {}) {
  const cat = db.select().from(categories).where(eq(categories.id, categoryId)).get();
  if (!cat) throw notFound("That category doesn't exist.");
  if (!cat.imagePath) return;
  db.update(categories).set({ imagePath: null, updatedAt: Date.now() }).where(eq(categories.id, categoryId)).run();
  logActivity(db, actor, { action: "category.image_remove", entityType: "category", entityId: String(categoryId), ipAddress: meta.ipAddress });
  await removeFiles(deps.storage ?? getStorage(), sizeKeys("category", cat.imagePath));
}

export async function removeBrandLogo(db: DB, actor: Actor, brandId: number, meta: Meta = {}, deps: ImageDeps = {}) {
  const brand = db.select().from(brands).where(eq(brands.id, brandId)).get();
  if (!brand) throw notFound("That brand doesn't exist.");
  if (!brand.logoPath) return;
  db.update(brands).set({ logoPath: null, updatedAt: Date.now() }).where(eq(brands.id, brandId)).run();
  logActivity(db, actor, { action: "brand.logo_remove", entityType: "brand", entityId: String(brandId), ipAddress: meta.ipAddress });
  await removeFiles(deps.storage ?? getStorage(), sizeKeys("brand", brand.logoPath));
}

/** "How to measure" picture of a size guide (FR-A2.7). */
export async function setSizeGuideImage(db: DB, actor: Actor, guideId: number, file: UploadFile, meta: Meta = {}, deps: ImageDeps = {}) {
  const guide = db.select({ id: sizeGuides.id, name: sizeGuides.name }).from(sizeGuides).where(eq(sizeGuides.id, guideId)).get();
  if (!guide) throw notFound("That size guide doesn't exist.");
  await storeSingle("sizeGuide", guideId, file, deps);
  logActivity(db, actor, { action: "size_guide.image_set", entityType: "size_guide", entityId: String(guideId), meta: { name: guide.name }, ipAddress: meta.ipAddress });
}

export async function removeSizeGuideImage(db: DB, actor: Actor, guideId: number, meta: Meta = {}, deps: ImageDeps = {}) {
  const guide = db.select().from(sizeGuides).where(eq(sizeGuides.id, guideId)).get();
  if (!guide) throw notFound("That size guide doesn't exist.");
  if (!guide.imageKey) return;
  db.update(sizeGuides).set({ imageKey: null, updatedAt: Date.now() }).where(eq(sizeGuides.id, guideId)).run();
  logActivity(db, actor, { action: "size_guide.image_remove", entityType: "size_guide", entityId: String(guideId), ipAddress: meta.ipAddress });
  await removeFiles(deps.storage ?? getStorage(), sizeKeys("sizeGuide", guide.imageKey));
}

/** Deletes a removed guide's picture files. */
export async function removeSizeGuideFiles(imageKey: string, deps: ImageDeps = {}) {
  await removeFiles(deps.storage ?? getStorage(), sizeKeys("sizeGuide", imageKey));
}

export async function setBannerImage(
  db: DB,
  actor: Actor,
  bannerId: number,
  slot: BannerImageSlot,
  file: UploadFile,
  meta: Meta = {},
  deps: ImageDeps = {},
) {
  const banner = db.select({ id: banners.id, title: banners.title }).from(banners).where(eq(banners.id, bannerId)).get();
  if (!banner) throw notFound("That banner doesn't exist.");
  const target: SingleTarget = slot === "mobile" ? "bannerMobile" : "banner";
  await storeSingle(target, bannerId, file, deps, `${slot}-`);
  logActivity(db, actor, {
    action: "banner.image_set",
    entityType: "banner",
    entityId: String(bannerId),
    meta: { title: banner.title, slot },
    ipAddress: meta.ipAddress,
  });
}

export async function removeBannerImage(
  db: DB,
  actor: Actor,
  bannerId: number,
  slot: BannerImageSlot,
  meta: Meta = {},
  deps: ImageDeps = {},
) {
  const banner = db.select().from(banners).where(eq(banners.id, bannerId)).get();
  if (!banner) throw notFound("That banner doesn't exist.");
  const previous = slot === "mobile" ? banner.mobileImageKey : banner.imageKey;
  if (!previous) return;
  const patch = slot === "mobile" ? { mobileImageKey: null } : { imageKey: null };
  db.update(banners).set({ ...patch, updatedAt: Date.now() }).where(eq(banners.id, bannerId)).run();
  logActivity(db, actor, {
    action: "banner.image_remove",
    entityType: "banner",
    entityId: String(bannerId),
    meta: { title: banner.title, slot },
    ipAddress: meta.ipAddress,
  });
  const target: ImageTarget = slot === "mobile" ? "bannerMobile" : "banner";
  await removeFiles(deps.storage ?? getStorage(), sizeKeys(target, previous));
}

/** Removes any stored WebP files for a deleted banner. */
export async function deleteBannerImageFiles(
  banner: { imageKey: string | null; mobileImageKey: string | null },
  deps: ImageDeps = {},
) {
  const keys: string[] = [];
  if (banner.imageKey) keys.push(...sizeKeys("banner", banner.imageKey));
  if (banner.mobileImageKey) keys.push(...sizeKeys("bannerMobile", banner.mobileImageKey));
  if (keys.length === 0) return;
  await removeFiles(deps.storage ?? getStorage(), keys);
}

// ── The image.process job ───────────────────────────────────────────────────

class BadImageError extends Error {}

/** Writes `${storageKey}-${w}.webp` for each width using pre-converted/validated image bytes (no sharp). */
export async function renderWebp(
  storage: Storage,
  input: Uint8Array,
  storageKey: string,
  widths: readonly number[],
  preSized?: Map<number, Uint8Array>,
) {
  const ext = detectImageType(input);
  if (!ext) {
    throw new BadImageError("Unsupported or unreadable image bytes.");
  }
  const dims = readImageDimensions(input, ext);
  const sanitized = stripImageMetadata(input);
  const contentType = imageContentType(ext);
  const resizer = getImageResizer();
  await Promise.all(
    widths.map(async (width) => {
      const candidate = preSized?.get(width);
      const candidateExt = candidate ? detectImageType(candidate) : null;
      if (candidate && candidateExt) {
        return storage.put(`${storageKey}-${width}.webp`, stripImageMetadata(candidate), {
          contentType: imageContentType(candidateExt),
        });
      }
      if (resizer) {
        const resized = await resizer(sanitized, Math.min(width, 1280), 78).catch(() => null);
        if (resized && resized.byteLength > 0 && resized.byteLength < sanitized.byteLength) {
          return storage.put(`${storageKey}-${width}.webp`, resized, { contentType: "image/webp" });
        }
      }
      return storage.put(`${storageKey}-${width}.webp`, sanitized, { contentType });
    }),
  );
  return dims;
}

/**
 * Handler for image.process. A file sharp can't read marks the photo failed (no retry);
 * storage errors throw so the queue retries.
 */
export async function processImageJob(db: DB, payload: ImageJobPayload, deps: ImageDeps = {}): Promise<void> {
  const storage = deps.storage ?? getStorage();
  if (payload.target === "product") {
    const img = db.select().from(productImages).where(eq(productImages.id, payload.id)).get();
    if (!img) return;
    const input = await storage.get(img.originalKey);
    const { map: preSized, tempKeys } = await loadVariants(storage, img.originalKey, payload.variantWidths);
    const setStatus = (values: Partial<typeof productImages.$inferInsert>) =>
      db.update(productImages).set({ ...values, updatedAt: Date.now() }).where(eq(productImages.id, img.id)).run();
    if (!input) {
      await removeFiles(storage, tempKeys);
      return void setStatus({ status: "failed" });
    }
    try {
      const size = await renderWebp(storage, input, img.storageKey, IMAGE_SIZES.product, preSized);
      // The photo may have been deleted while it was being processed.
      if (!db.select({ id: productImages.id }).from(productImages).where(eq(productImages.id, img.id)).get()) {
        await removeFiles(storage, [...sizeKeys("product", img.storageKey), ...tempKeys]);
        return;
      }
      setStatus({ status: "ready", ...size });
      await removeFiles(storage, tempKeys);
    } catch (error) {
      if (error instanceof BadImageError) {
        await removeFiles(storage, tempKeys);
        return void setStatus({ status: "failed" });
      }
      throw error;
    }
    return;
  }

  if (payload.target === "returnPhoto") {
    // FR-R.4: one 1280px WebP replaces the customer's original; both stay under private/.
    const input = await storage.get(payload.originalKey);
    if (!input) return;
    try {
      await renderWebp(storage, input, payload.storageKey, [1280]);
    } catch (error) {
      if (error instanceof BadImageError) return; // keep the original: staff can still open it
      throw error;
    }
    const key = `${payload.storageKey}-1280.webp`;
    const updated = db
      .update(returnRequests)
      .set({ photoStorageKey: key, updatedAt: Date.now() })
      .where(and(eq(returnRequests.id, payload.id), eq(returnRequests.photoStorageKey, payload.originalKey)))
      .returning({ id: returnRequests.id })
      .get();
    await removeFiles(storage, updated ? [payload.originalKey] : [key]);
    return;
  }

  if (payload.target === "reviewPhoto") {
    // FR-9.2: the WebP sizes replace the customer's original; all of it stays under private/ because
    // the photo is public only while its review is approved.
    const input = await storage.get(payload.originalKey);
    if (!input) return;
    const sizes = REVIEW_PHOTO_SIZES.map((w) => `${payload.storageKey}-${w}.webp`);
    const setKey = (key: string | null) =>
      db
        .update(reviews)
        .set({ photoStorageKey: key, updatedAt: Date.now() })
        .where(and(eq(reviews.id, payload.id), eq(reviews.photoStorageKey, payload.originalKey)))
        .returning({ id: reviews.id })
        .get();
    try {
      await renderWebp(storage, input, payload.storageKey, REVIEW_PHOTO_SIZES);
    } catch (error) {
      if (!(error instanceof BadImageError)) throw error;
      setKey(null); // unreadable photo: the review stays, without it
      return void (await removeFiles(storage, [payload.originalKey, ...sizes]));
    }
    const updated = setKey(payload.storageKey);
    // The review may have been deleted while the photo was being processed.
    await removeFiles(storage, updated ? [payload.originalKey] : [payload.originalKey, ...sizes]);
    return;
  }

  if (payload.target === "logo") {
    const input = await storage.get(payload.originalKey);
    if (!input) return;
    try {
      await renderWebp(storage, input, payload.storageKey, IMAGE_SIZES.logo);
    } catch (error) {
      if (error instanceof BadImageError) return void (await storage.delete(payload.originalKey));
      throw error;
    }
    const previous = getSetting(db, "store.logo_key");
    setSettings(db, { "store.logo_key": payload.storageKey });
    await removeFiles(storage, [
      payload.originalKey,
      ...(previous && previous !== payload.storageKey ? sizeKeys("logo", previous) : []),
    ]);
    return;
  }

  const targetSpec =
    payload.target === "category"
      ? { table: categories, column: "imagePath" as const }
      : payload.target === "brand"
        ? { table: brands, column: "logoPath" as const }
        : payload.target === "banner"
          ? { table: banners, column: "imageKey" as const }
          : payload.target === "sizeGuide"
            ? { table: sizeGuides, column: "imageKey" as const }
            : { table: banners, column: "mobileImageKey" as const };
  const input = await storage.get(payload.originalKey);
  if (!input) return;
  const { map: preSized, tempKeys } = await loadVariants(storage, payload.originalKey, payload.variantWidths);
  try {
    await renderWebp(storage, input, payload.storageKey, IMAGE_SIZES[payload.target], preSized);
  } catch (error) {
    if (error instanceof BadImageError) {
      await removeFiles(storage, [payload.originalKey, ...tempKeys]);
      return;
    }
    throw error;
  }
  const row = db.select().from(targetSpec.table).where(eq(targetSpec.table.id, payload.id)).get() as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    await removeFiles(storage, [payload.originalKey, ...tempKeys, ...sizeKeys(payload.target, payload.storageKey)]);
    return;
  }
  const previous = row[targetSpec.column] as string | null;
  db.update(targetSpec.table)
    .set({ [targetSpec.column]: payload.storageKey, updatedAt: Date.now() })
    .where(eq(targetSpec.table.id, payload.id))
    .run();
  await removeFiles(storage, [
    payload.originalKey,
    ...tempKeys,
    ...(previous && previous !== payload.storageKey ? sizeKeys(payload.target, previous) : []),
  ]);
}

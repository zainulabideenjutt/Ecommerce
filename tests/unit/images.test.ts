import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DB } from "@/server/db/client";
import { brands, categories, jobs, productImages } from "@/server/db/schema";
import { SqliteQueue } from "@/server/queue/sqlite-queue";
import * as img from "@/server/services/images";
import { createProduct, duplicateProduct, getProduct } from "@/server/services/products";
import { createBrand, createCategory } from "@/server/services/taxonomy";
import type { LocalDiskStorage } from "@/server/storage/local-disk";
import { productInputSchema } from "@/shared/catalog";
import { makeActor } from "../setup/catalog";
import { createTestDb } from "../setup/db";
import { photo, tempStorage } from "../setup/images";
import sharpModule from "sharp";

const meta = (data: Uint8Array) =>
  (sharpModule as unknown as (d: Uint8Array) => { metadata(): Promise<{ width: number; height: number; format: string }> })(data).metadata();

let db: DB;
let actor: ReturnType<typeof makeActor>;
let storage: LocalDiskStorage;
let cleanup: () => void;
let queue: SqliteQueue;
let deps: img.ImageDeps;
let productId: number;

beforeEach(() => {
  db = createTestDb();
  actor = makeActor(db);
  ({ storage, cleanup } = tempStorage());
  queue = new SqliteQueue(db);
  deps = { storage, queue };
  const cat = createCategory(db, actor, { name: "Men" });
  productId = createProduct(db, actor, productInputSchema.parse({ name: "Fleece", categoryId: cat.id, price: 499900, variants: [{ sku: "F-1" }] })).id;
});
afterEach(() => cleanup());

/** Runs every queued image.process job, like the worker does. */
async function runJobs() {
  await queue.process({ "image.process": (p: img.ImageJobPayload) => img.processImageJob(db, p, deps) }, { limit: 50 });
}

describe("detectImageType", () => {
  it("reads the real type from the file's bytes", async () => {
    expect(img.detectImageType(await photo(10, 10))).toBe("jpg");
    expect(img.detectImageType(await photo(10, 10, "png"))).toBe("png");
    expect(img.detectImageType(new TextEncoder().encode("<svg onload=alert(1)></svg>"))).toBeNull();
  });
});

describe("product photos (FR-A2.1, NFR-4)", () => {
  it("stores the upload, queues a job, and the job writes 320/640/1024 WebP files", async () => {
    const list = await img.addProductImages(db, actor, productId, [{ name: "a.jpg", data: await photo(1600, 2000) }], {}, deps);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ status: "processing", src: null });
    expect(db.select().from(jobs).all().map((j) => j.type)).toEqual(["image.process"]);

    await runJobs();
    const [ready] = img.listProductImages(db, productId);
    expect(ready).toMatchObject({ status: "ready", width: 1600, height: 2000 });
    expect(ready!.src).toBe(`/uploads/${ready!.storageKey}-640.webp`);
    expect(ready!.srcSet).toContain("-320.webp 320w");
    for (const w of [320, 640, 1024]) {
      const file = await storage.get(`${ready!.storageKey}-${w}.webp`);
      const m = await meta(file!);
      expect(m.width).toBe(1600);
    }
    expect(await storage.exists(ready!.originalKey)).toBe(true);
    expect(getProduct(db, productId).images).toHaveLength(1);
  });

  it("never enlarges a small photo", async () => {
    await img.addProductImages(db, actor, productId, [{ name: "s.png", data: await photo(500, 500, "png") }], {}, deps);
    await runJobs();
    const [ready] = img.listProductImages(db, productId);
    expect([ready!.width, ready!.height]).toEqual([500, 500]);
    expect((await meta((await storage.get(`${ready!.storageKey}-1024.webp`))!)).width).toBe(500);
  });

  it("rejects files that aren't photos, and too many photos", async () => {
    const text = new TextEncoder().encode("hello, not a photo at all");
    await expect(img.addProductImages(db, actor, productId, [{ name: "x.jpg", data: text }], {}, deps)).rejects.toMatchObject({ status: 422 });
    const many = await Promise.all(Array.from({ length: 11 }, async (_, i) => ({ name: `${i}.jpg`, data: await photo(20, 20) })));
    await expect(img.addProductImages(db, actor, productId, many, {}, deps)).rejects.toMatchObject({ status: 422 });
    expect(db.select().from(productImages).all()).toHaveLength(0);
  });

  it("marks a broken photo as failed instead of retrying forever", async () => {
    const broken = new TextEncoder().encode("not an image file"); // invalid magic bytes
    await img.addProductImages(db, actor, productId, [{ name: "b.jpg", data: await photo(800, 800) }], {}, deps);
    const [row] = img.listProductImages(db, productId);
    await storage.put(row!.originalKey, broken);
    await runJobs();
    expect(img.listProductImages(db, productId)[0]!.status).toBe("failed");
    expect(db.select().from(jobs).all()[0]!.status).toBe("done");
  });

  it("reorders photos (all ids required) and deletes a photo with its files", async () => {
    const files = await Promise.all([1, 2, 3].map(async (i) => ({ name: `${i}.jpg`, data: await photo(300, 300) })));
    const list = await img.addProductImages(db, actor, productId, files, {}, deps);
    await runJobs();
    const ids = list.map((i) => i.id);
    const reordered = img.reorderProductImages(db, actor, productId, [ids[2]!, ids[0]!, ids[1]!]);
    expect(reordered.map((i) => i.id)).toEqual([ids[2], ids[0], ids[1]]);
    expect(() => img.reorderProductImages(db, actor, productId, [ids[0]!, ids[1]!])).toThrow(/photo list changed/);

    const gone = reordered[0]!;
    await img.deleteProductImage(db, actor, gone.id, {}, deps);
    expect(img.listProductImages(db, productId).map((i) => i.id)).toEqual([ids[0], ids[1]]);
    expect(await storage.exists(`${gone.storageKey}-640.webp`)).toBe(false);
    expect(await storage.exists(gone.originalKey)).toBe(false);
  });

  it("copies photos when a product is duplicated", async () => {
    await img.addProductImages(db, actor, productId, [{ name: "a.jpg", data: await photo(400, 400) }], {}, deps);
    await runJobs();
    const copy = duplicateProduct(db, actor, productId);
    await img.copyProductImages(db, productId, copy.id, deps);
    await runJobs();
    const [copied] = img.listProductImages(db, copy.id);
    expect(copied!.status).toBe("ready");
    expect(copied!.storageKey).toMatch(new RegExp(`^products/${copy.id}/`));
  });
});

describe("category image and brand logo (FR-A2.6)", () => {
  it("sets a category image, then replaces it and removes the old files", async () => {
    const cat = db.select().from(categories).get()!;
    await img.setCategoryImage(db, actor, cat.id, { name: "c.jpg", data: await photo(900, 600) }, {}, deps);
    expect(db.select().from(categories).where(eq(categories.id, cat.id)).get()!.imagePath).toBeNull();
    await runJobs();
    const first = db.select().from(categories).where(eq(categories.id, cat.id)).get()!.imagePath!;
    expect(await storage.exists(`${first}-640.webp`)).toBe(true);

    await img.setCategoryImage(db, actor, cat.id, { name: "d.jpg", data: await photo(900, 600) }, {}, deps);
    await runJobs();
    const second = db.select().from(categories).where(eq(categories.id, cat.id)).get()!.imagePath!;
    expect(second).not.toBe(first);
    expect(await storage.exists(`${first}-640.webp`)).toBe(false);

    await img.removeCategoryImage(db, actor, cat.id, {}, deps);
    expect(db.select().from(categories).where(eq(categories.id, cat.id)).get()!.imagePath).toBeNull();
    expect(await storage.exists(`${second}-320.webp`)).toBe(false);
  });

  it("sets a brand logo", async () => {
    const brand = createBrand(db, actor, { name: "Zain Wear" });
    await img.setBrandLogo(db, actor, brand.id, { name: "l.png", data: await photo(600, 200, "png") }, {}, deps);
    await runJobs();
    const logo = db.select().from(brands).where(eq(brands.id, brand.id)).get()!.logoPath!;
    expect(await storage.exists(`${logo}-320.webp`)).toBe(true);
    expect((await meta((await storage.get(`${logo}-320.webp`))!)).width).toBe(600);
  });
});

import { eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { activityLog, productImports, products, productVariants, stockMovements } from "@/server/db/schema";
import { resetEnvCache } from "@/server/lib/env";
import { parseCsv } from "@/server/lib/csv";
import { getQueue } from "@/server/queue";
import { jobHandlers } from "@/server/queue/handlers";
import { exportProductsCsv, runProductImport } from "@/server/services/product-csv";
import { createProduct, getProduct } from "@/server/services/products";
import { setStorage } from "@/server/storage";
import { createBrand, createCategory, createTag } from "@/server/services/taxonomy";
import { productInputSchema } from "@/shared/catalog";
import { PRODUCT_CSV_COLUMNS, type ProductImportDetail, type ProductImportSummary } from "@/shared/product-import";
import { authed, createUser, ORIGIN, signIn } from "../setup/auth";
import { makeActor, seedOptions } from "../setup/catalog";
import { tempStorage } from "../setup/images";

// Phase 18: product CSV import/export (FR-A2.5). Import validates every row, saves each
// product whole or not at all, and is idempotent by SKU (the same file twice changes nothing).

let admin: string;
let staff: string;
let categoryId: number;
let options: ReturnType<typeof seedOptions>;
let temp: ReturnType<typeof tempStorage>;

beforeAll(() => resetEnvCache());

beforeEach(async () => {
  const db = getDb();
  temp = tempStorage();
  setStorage(temp.storage);
  options = seedOptions(db);
  categoryId = createCategory(db, makeActor(db), { name: "Men's Tracksuits", slug: "mens-tracksuits" }).id;
  createBrand(db, makeActor(db), { name: "Zain Pro", slug: "zain-pro" });
  createTag(db, makeActor(db), { name: "Winter", slug: "winter" });
  await createUser("admin");
  await createUser("staff");
  admin = await signIn("admin@zainwear.test");
  staff = await signIn("staff@zainwear.test");
});

afterEach(() => {
  setStorage(undefined);
  temp.cleanup();
});

const HEADER = "sku,product_slug,name,category,brand,status,price,sale_price,stock,options,tags";
const csv = (...lines: string[]) => [HEADER, ...lines].join("\n");
const fleeceM = "ZW-FLC-M,classic-fleece,Classic Fleece Tracksuit,mens-tracksuits,zain-pro,published,4999,,10,Size: M,winter";
const fleeceL = "ZW-FLC-L,classic-fleece,Classic Fleece Tracksuit,mens-tracksuits,zain-pro,published,4999,,4,Size: L,winter";
const actor = () => makeActor(getDb());
const movements = () => getDb().select().from(stockMovements).all();
const productBySlug = (slug: string) => getDb().select().from(products).where(eq(products.slug, slug)).get();

describe("runProductImport", () => {
  it("creates a product with its sizes, brand, tag and stock (logged as csv_import)", () => {
    const r = runProductImport(getDb(), actor(), csv(fleeceM, fleeceL));
    expect(r).toEqual({ totalRows: 2, created: 2, updated: 0, unchanged: 0, errors: [] });
    const p = getProduct(getDb(), productBySlug("classic-fleece")!.id);
    expect(p).toMatchObject({ name: "Classic Fleece Tracksuit", status: "published", price: 499_900, totalStock: 14 });
    expect(p.brand?.name).toBe("Zain Pro");
    expect(p.tags.map((t) => t.slug)).toEqual(["winter"]);
    expect(p.variants.map((v) => [v.sku, v.stock, v.options.map((o) => o.value)])).toEqual([
      ["ZW-FLC-M", 10, ["M"]],
      ["ZW-FLC-L", 4, ["L"]],
    ]);
    expect(movements().map((m) => [m.reason, m.delta])).toEqual([
      ["csv_import", 10],
      ["csv_import", 4],
    ]);
  });

  it("is idempotent: the same file again changes nothing", () => {
    runProductImport(getDb(), actor(), csv(fleeceM, fleeceL));
    const before = productBySlug("classic-fleece")!;
    const moves = movements().length;
    const logs = getDb().select().from(activityLog).all().length;

    const again = runProductImport(getDb(), actor(), csv(fleeceM, fleeceL));
    expect(again).toEqual({ totalRows: 2, created: 0, updated: 0, unchanged: 2, errors: [] });
    expect(productBySlug("classic-fleece")!.updatedAt).toBe(before.updatedAt);
    expect(movements()).toHaveLength(moves);
    expect(getDb().select().from(activityLog).all()).toHaveLength(logs);
    expect(getDb().select().from(products).all()).toHaveLength(1);
  });

  it("updates only what changed: a new price updates every row, a stock change only its SKU", () => {
    runProductImport(getDb(), actor(), csv(fleeceM, fleeceL));
    const r1 = runProductImport(getDb(), actor(), csv(fleeceM.replace(",10,", ",7,"), fleeceL));
    expect(r1).toMatchObject({ created: 0, updated: 1, unchanged: 1 });
    expect(movements().at(-1)).toMatchObject({ reason: "csv_import", delta: -3, stockAfter: 7, note: "CSV import" });

    const r2 = runProductImport(getDb(), actor(), csv(fleeceM.replace("4999", "4499"), fleeceL.replace("4999", "4499")));
    expect(r2).toMatchObject({ updated: 2, unchanged: 0 });
    expect(productBySlug("classic-fleece")!.price).toBe(449_900);
  });

  it("adds a new size to an existing product and leaves sizes missing from the file alone", () => {
    runProductImport(getDb(), actor(), csv(fleeceM, fleeceL));
    const xl = "ZW-FLC-XL,classic-fleece,,,,,,,2,Size: XL,";
    const r = runProductImport(getDb(), actor(), `sku,product_slug,name,category,brand,status,price,sale_price,stock,options,tags\n${xl}`);
    expect(r.errors).toEqual([]);
    expect(r).toMatchObject({ created: 1 });
    const p = getProduct(getDb(), productBySlug("classic-fleece")!.id);
    expect(p.variants.map((v) => [v.sku, v.isActive, v.stock])).toEqual([
      ["ZW-FLC-M", true, 10],
      ["ZW-FLC-L", true, 4],
      ["ZW-FLC-XL", true, 2],
    ]);
    // Empty name/category/price cells kept the product's values; empty brand/tags cleared them.
    expect(p).toMatchObject({ name: "Classic Fleece Tracksuit", price: 499_900, brandId: null });
    expect(p.tags).toEqual([]);
  });

  it("only touches columns that are in the file", () => {
    runProductImport(getDb(), actor(), csv(fleeceM, fleeceL));
    const r = runProductImport(getDb(), actor(), "sku,stock\nZW-FLC-M,25");
    expect(r).toMatchObject({ updated: 1, unchanged: 0, errors: [] });
    const p = getProduct(getDb(), productBySlug("classic-fleece")!.id);
    expect(p.brand?.name).toBe("Zain Pro");
    expect(p.tags.map((t) => t.slug)).toEqual(["winter"]);
    expect(p.variants.find((v) => v.sku === "ZW-FLC-M")!.stock).toBe(25);
  });

  it("reports bad rows with their line and reason, skips the whole product, and imports the rest", () => {
    const r = runProductImport(
      getDb(),
      actor(),
      csv(
        fleeceM, // line 2: fine, but its product has a bad row
        "ZW-FLC-L,classic-fleece,Classic Fleece Tracksuit,mens-tracksuits,zain-pro,published,49.999,,4,Size: L,winter", // 3
        "ZW-MSH-M,mesh-set,Mesh Set,mens-tracksuit,,draft,2999,,1,Size: M,", // 4: unknown category
        ",mesh-set,Mesh Set,mens-tracksuits,,draft,2999,,1,Size: L,", // 5: no SKU
        "ZW-HD-M,hoodie,Hoodie,mens-tracksuits,,draft,1999,2500,3,Size: M,", // 6: sale above price
        "ZW-OK-S,ok-set,OK Set,mens-tracksuits,,draft,1500,,1,Size: S,", // 7: fine
        "ZW-OK-S,ok-set,OK Set,mens-tracksuits,,draft,1500,,1,Size: S,", // 8: repeated SKU
        "ZW-XX-M,xx,XX,mens-tracksuits,,draft,1500,,1,Size: Huge,", // 9: unknown size
      ),
    );
    expect(r.errors).toEqual([
      { row: 2, sku: "ZW-FLC-M", message: "Not imported because row 3 of the same product has a problem." },
      { row: 3, sku: "ZW-FLC-L", message: "price must be an amount in rupees, like 2499." },
      { row: 4, sku: "ZW-MSH-M", message: "Category 'mens-tracksuit' doesn't exist. Add it under Categories first, or use its URL name." },
      { row: 5, sku: "", message: "SKU is required." },
      { row: 6, sku: "ZW-HD-M", message: "The sale price must be lower than the price." },
      { row: 8, sku: "ZW-OK-S", message: "This SKU is already on row 7. Each SKU can appear once." },
      { row: 9, sku: "ZW-XX-M", message: "Size 'Huge' doesn't exist. Add it under Sizes & colours first." },
    ]);
    expect(r).toMatchObject({ totalRows: 8, created: 1, updated: 0, unchanged: 0 });
    expect(getDb().select({ slug: products.slug }).from(products).all()).toEqual([{ slug: "ok-set" }]);
    expect(getDb().select().from(productVariants).all()).toHaveLength(1);
  });

  it("says what a new product is missing and refuses a SKU that belongs to another product", () => {
    runProductImport(getDb(), actor(), csv(fleeceM));
    const r = runProductImport(
      getDb(),
      actor(),
      ["sku,product_slug,name,category,price", "ZW-NEW-1,new-one,,mens-tracksuits,", "ZW-FLC-M,other-product,X,mens-tracksuits,100"].join("\n"),
    );
    expect(r.errors).toEqual([
      { row: 2, sku: "ZW-NEW-1", message: "A new product needs name, price." },
      { row: 3, sku: "ZW-FLC-M", message: "SKU ZW-FLC-M belongs to product 'classic-fleece', but product_slug says 'other-product'." },
    ]);
  });

  it("stops on file problems: no sku column, unknown columns, no rows", () => {
    expect(() => runProductImport(getDb(), actor(), "name,price\nX,1")).toThrow("The file has no sku column.");
    expect(() => runProductImport(getDb(), actor(), "sku,stok\nA,1")).toThrow("Unknown column: stok. Use the column names from the template.");
    expect(() => runProductImport(getDb(), actor(), "sku,price\n")).toThrow("The file has no product rows.");
  });

  it("export → import of the whole catalog changes nothing (round trip)", () => {
    const db = getDb();
    createProduct(
      db,
      actor(),
      productInputSchema.parse({
        name: 'Fleece, "Pro" Edition',
        categoryId,
        price: 650_000,
        salePrice: 599_900,
        saleStartsAt: Date.parse("2026-12-01T00:00:00+05:00"),
        saleEndsAt: Date.parse("2026-12-31T23:59:00+05:00"),
        weightGrams: 700,
        gstPercent: 18,
        descriptionHtml: "<p>Warm, soft</p>\n<ul><li>Zip</li></ul>",
        metaTitle: "Fleece Pro",
        status: "published",
        isFeatured: true,
        variants: [
          { sku: "PRO-BLK-M", optionValueIds: [options.size.M!, options.colour.Black!], stock: 5, price: 660_000 },
          { sku: "PRO-BLK-L", optionValueIds: [options.size.L!, options.colour.Black!], stock: 0, isActive: false },
        ],
      }),
    );
    const exported = exportProductsCsv(db);
    const rows = parseCsv(exported);
    expect(rows[0]!.cells).toEqual([...PRODUCT_CSV_COLUMNS]);
    const m = Object.fromEntries(PRODUCT_CSV_COLUMNS.map((c, i) => [c, rows[1]!.cells[i]]));
    expect(m).toMatchObject({
      sku: "PRO-BLK-M",
      name: 'Fleece, "Pro" Edition',
      category: "mens-tracksuits",
      price: "6500",
      sale_price: "5999",
      sale_starts: "2026-12-01 00:00",
      sale_ends: "2026-12-31 23:59",
      variant_price: "6600",
      stock: "5",
      options: "Size: M | Colour: Black",
      featured: "yes",
    });
    expect(rows[2]!.cells[PRODUCT_CSV_COLUMNS.indexOf("variant_active")]).toBe("no");

    const before = movements().length;
    const r = runProductImport(db, actor(), exported);
    expect(r).toEqual({ totalRows: 2, created: 0, updated: 0, unchanged: 2, errors: [] });
    expect(movements()).toHaveLength(before);
  });
});

describe("product CSV API", () => {
  async function upload(body: string, name = "products.csv", cookie = admin) {
    const form = new FormData();
    form.append("file", new File([body], name, { type: "text/csv" }));
    // No JSON content type here: the browser sets the multipart boundary itself.
    return app.request("/api/admin/products/import", { method: "POST", body: form, headers: { cookie, origin: ORIGIN } });
  }

  it("is for Admins only", async () => {
    expect((await upload(csv(fleeceM), "products.csv", staff)).status).toBe(403);
    expect((await app.request("/api/admin/products/export.csv", authed(staff))).status).toBe(403);
    expect((await app.request("/api/admin/products/imports", authed(staff))).status).toBe(403);
    expect((await app.request("/api/admin/products/import", { method: "POST", headers: { origin: ORIGIN } })).status).toBe(401);
  });

  it("queues the upload, the job imports it, and the history shows the counts and errors", async () => {
    const res = await upload(csv(fleeceM, "ZW-BAD,bad,Bad,nope,,draft,10,,1,,"));
    const text = await res.text();
    expect(res.status, text).toBe(202);
    const started = JSON.parse(text) as ProductImportSummary;
    expect(started).toMatchObject({ fileName: "products.csv", status: "pending", createdByName: expect.any(String) });

    await getQueue().process(jobHandlers);

    const detail = (await (await app.request(`/api/admin/products/imports/${started.id}`, authed(admin))).json()) as ProductImportDetail;
    expect(detail).toMatchObject({ status: "done", totalRows: 2, created: 1, updated: 0, unchanged: 0, errorCount: 1 });
    expect(detail.errors).toEqual([{ row: 3, sku: "ZW-BAD", message: "Category 'nope' doesn't exist. Add it under Categories first, or use its URL name." }]);

    const list = (await (await app.request("/api/admin/products/imports", authed(admin))).json()) as { imports: ProductImportSummary[] };
    expect(list.imports.map((i) => [i.id, i.status])).toEqual([[started.id, "done"]]);

    const report = await app.request(`/api/admin/products/imports/${started.id}/errors.csv`, authed(admin));
    expect(report.headers.get("content-disposition")).toContain(`import-${started.id}-errors.csv`);
    expect((await report.text()).replace(/^﻿/, "")).toBe(
      // The message has a comma, so it is quoted.
      "Row,SKU,Problem\r\n3,ZW-BAD,\"Category 'nope' doesn't exist. Add it under Categories first, or use its URL name.\"\r\n",
    );

    const actions = getDb().select().from(activityLog).all().map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(["product.import_start", "product.import", "product.create"]));
  });

  it("marks a broken file as failed with a reason", async () => {
    const started = (await (await upload("name,price\nX,1")).json()) as ProductImportSummary;
    await getQueue().process(jobHandlers);
    const row = getDb().select().from(productImports).where(eq(productImports.id, started.id)).get()!;
    expect(row).toMatchObject({ status: "failed", failureMessage: "The file has no sku column." });
  });

  it("rejects non-CSV and empty files before queueing", async () => {
    const a = await upload("x", "products.xlsx");
    expect(a.status).toBe(422);
    expect(((await a.json()) as { error: { fields: Record<string, string[]> } }).error.fields.file?.[0]).toContain(".csv");
    expect((await upload("", "empty.csv")).status).toBe(422);
    expect(getDb().select().from(productImports).all()).toHaveLength(0);
  });

  it("downloads the export and the template as CSV", async () => {
    runProductImport(getDb(), makeActor(getDb()), csv(fleeceM));
    const res = await app.request("/api/admin/products/export.csv", authed(admin));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toMatch(/products-\d{4}-\d{2}-\d{2}\.csv/);
    const rows = parseCsv(await res.text());
    expect(rows.map((r) => r.cells[0])).toEqual(["sku", "ZW-FLC-M"]);

    const tpl = await app.request("/api/admin/products/import/template.csv", authed(admin));
    expect(parseCsv(await tpl.text())[0]!.cells).toEqual([...PRODUCT_CSV_COLUMNS]);
    // /products/:id still works next to these paths.
    const id = productBySlug("classic-fleece")!.id;
    expect((await app.request(`/api/admin/products/${id}`, authed(admin))).status).toBe(200);
  });
});

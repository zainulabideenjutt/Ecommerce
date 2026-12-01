import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { DB } from "@/server/db/client";
import { activityLog, products, stockMovements } from "@/server/db/schema";
import * as svc from "@/server/services/products";
import { createBrand, createCategory, createTag } from "@/server/services/taxonomy";
import { productInputSchema, productListQuerySchema, productUpdateSchema, type ProductInput, type ProductUpdate } from "@/shared/catalog";
import { makeActor, seedOptions } from "../setup/catalog";
import { createTestDb } from "../setup/db";

let db: DB;
let actor: ReturnType<typeof makeActor>;
let opt: ReturnType<typeof seedOptions>;
let menId: number;
let fleeceId: number;

beforeEach(() => {
  db = createTestDb();
  actor = makeActor(db);
  opt = seedOptions(db);
  menId = createCategory(db, actor, { name: "Men" }).id;
  fleeceId = createCategory(db, actor, { name: "Fleece", parentId: menId }).id;
});

const err = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e as { status: number; code: string; fields?: Record<string, string[]> };
  }
  throw new Error("expected an error");
};

const create = (input: Partial<ProductInput> = {}) =>
  svc.createProduct(
    db,
    actor,
    productInputSchema.parse({ name: "Fleece Tracksuit", categoryId: fleeceId, price: 499900, variants: [{ sku: "FT-1", stock: 10 }], ...input }),
  );
const update = (id: number, input: ProductUpdate) => svc.updateProduct(db, actor, id, productUpdateSchema.parse(input));

const sizeColour = () => [
  { sku: "ft-blk-m", optionValueIds: [opt.size.M!, opt.colour.Black!], stock: 4 },
  { sku: "FT-BLK-L", optionValueIds: [opt.size.L!, opt.colour.Black!], stock: 0, price: 529900 },
  { sku: "FT-GRY-M", optionValueIds: [opt.colour.Grey!, opt.size.M!], stock: 2 },
];

describe("createProduct (FR-A2.1, FR-A2.2)", () => {
  it("creates a simple product with one default variant and logs opening stock", () => {
    const p = create({ descriptionHtml: "<p>Warm<script>x()</script></p>", specifications: [{ label: "Fabric", value: "Fleece" }] });
    expect(p.slug).toBe("fleece-tracksuit");
    expect(p.status).toBe("draft");
    expect(p.descriptionHtml).toBe("<p>Warm</p>");
    expect(p.specifications).toEqual([{ label: "Fabric", value: "Fleece" }]);
    expect(p.variants).toHaveLength(1);
    expect(p.variants[0]).toMatchObject({ sku: "FT-1", stock: 10, isDefault: true, price: null });
    expect(p.totalStock).toBe(10);
    expect(p.minPrice).toBe(499900);
    const moves = db.select().from(stockMovements).all();
    expect(moves).toMatchObject([{ variantId: p.variants[0]!.id, delta: 10, stockAfter: 10, reason: "initial", actorUserId: actor.id }]);
    expect(db.select().from(activityLog).all().map((l) => l.action)).toContain("product.create");
  });

  it("creates size × colour variants with their own SKU, price and stock", () => {
    const brand = createBrand(db, actor, { name: "Zain Wear" });
    const tag = createTag(db, actor, { name: "Winter" });
    const p = create({ variants: sizeColour(), brandId: brand.id, tagIds: [tag.id, tag.id], status: "published", isFeatured: true });
    expect(p.variants.map((v) => v.sku)).toEqual(["FT-BLK-M", "FT-BLK-L", "FT-GRY-M"]);
    expect(p.variants[0]!.options.map((o) => `${o.attributeName}:${o.value}`)).toEqual(["Size:M", "Colour:Black"]);
    expect(p.totalStock).toBe(6);
    expect(p.minPrice).toBe(499900);
    expect(p.brand?.name).toBe("Zain Wear");
    expect(p.tags.map((t) => t.name)).toEqual(["Winter"]);
    expect([p.status, p.isFeatured]).toEqual(["published", true]);
    expect(p.variants.filter((v) => v.isDefault)).toHaveLength(1);
    // Zero opening stock writes no movement.
    expect(db.select().from(stockMovements).all()).toHaveLength(2);
  });

  it("makes slugs unique and rejects a taken explicit slug", () => {
    create();
    expect(create({ variants: [{ sku: "FT-2" }] }).slug).toBe("fleece-tracksuit-2");
    const e = err(() => create({ slug: "fleece-tracksuit", variants: [{ sku: "FT-3" }] }));
    expect([e.status, e.code]).toEqual([409, "SLUG_TAKEN"]);
  });

  it("rejects a SKU used by another product (409) or twice in the same product (422)", () => {
    create();
    const taken = err(() => create({ name: "Other", variants: [{ sku: "ft-1" }] }));
    expect([taken.status, taken.code]).toEqual([409, "SKU_TAKEN"]);
    expect(taken.fields?.["variants.0.sku"]).toBeDefined();
    const twice = err(() => create({ name: "Other", variants: [{ sku: "A1", optionValueIds: [opt.size.M!] }, { sku: "a1", optionValueIds: [opt.size.L!] }] }));
    expect([twice.status, twice.code]).toEqual([422, "VALIDATION_ERROR"]);
    expect(twice.fields?.["variants.1.sku"]).toBeDefined();
  });

  it("checks variant options: one value per attribute, same attributes, no duplicates", () => {
    const two = err(() => create({ variants: [{ sku: "X1", optionValueIds: [opt.size.M!, opt.size.L!] }] }));
    expect(two.fields?.["variants.0.optionValueIds"]).toBeDefined();
    const mixed = err(() =>
      create({ variants: [{ sku: "X1", optionValueIds: [opt.size.M!] }, { sku: "X2", optionValueIds: [opt.colour.Black!] }] }),
    );
    expect(mixed.fields?.["variants.1.optionValueIds"]).toBeDefined();
    const dup = err(() =>
      create({ variants: [{ sku: "X1", optionValueIds: [opt.size.M!] }, { sku: "X2", optionValueIds: [opt.size.M!] }] }),
    );
    expect(dup.fields?.["variants.1.optionValueIds"]?.[0]).toMatch(/already has these options/);
    const none = err(() => create({ variants: [{ sku: "X1" }, { sku: "X2", optionValueIds: [opt.size.M!] }] }));
    expect(none.fields?.["variants.0.optionValueIds"]).toBeDefined();
    const missing = err(() => create({ variants: [{ sku: "X1", optionValueIds: [99999] }] }));
    expect(missing.fields?.["variants.0.optionValueIds"]).toBeDefined();
  });

  it("checks sale price and sale dates", () => {
    expect(err(() => create({ salePrice: 499900 })).fields?.salePrice).toBeDefined();
    expect(err(() => create({ saleStartsAt: 1000 })).fields?.salePrice).toBeDefined();
    expect(err(() => create({ salePrice: 399900, saleStartsAt: 2000, saleEndsAt: 1000 })).fields?.saleEndsAt).toBeDefined();
    expect(err(() => create({ variants: [{ sku: "V", price: 300000, salePrice: 300000 }] })).fields?.["variants.0.salePrice"]).toBeDefined();
    const ok = create({ salePrice: 399900, saleStartsAt: 1000, saleEndsAt: 2000 });
    expect([ok.salePrice, ok.saleStartsAt, ok.saleEndsAt]).toEqual([399900, 1000, 2000]);
  });

  it("checks that the category, brand and tags exist", () => {
    const e = err(() => create({ categoryId: 999, brandId: 999, tagIds: [999] }));
    expect(Object.keys(e.fields ?? {}).sort()).toEqual(["brandId", "categoryId", "tagIds"]);
  });
});

describe("updateProduct", () => {
  it("updates fields, keeps the slug on rename and re-sanitizes the description", () => {
    const p = create();
    const u = update(p.id, { name: "Winter Fleece", descriptionHtml: "<p onclick=x>Hi</p>", status: "hidden", gstPercent: 18 });
    expect([u.name, u.slug, u.descriptionHtml, u.status, u.gstPercent]).toEqual(["Winter Fleece", "fleece-tracksuit", "<p>Hi</p>", "hidden", 18]);
  });

  it("edits variants: changes price/options, adds new ones, switches off the ones left out", () => {
    const p = create({ variants: sizeColour() });
    const [m, l, grey] = p.variants;
    const u = update(p.id, {
      variants: [
        { id: m!.id, sku: m!.sku, optionValueIds: [opt.size.M!, opt.colour.Black!], price: 459900, stock: 999 },
        { id: grey!.id, sku: grey!.sku, optionValueIds: [opt.size.M!, opt.colour.Grey!] },
        { sku: "FT-NVY-XL", optionValueIds: [opt.size.XL!, opt.colour.Navy!], stock: 3 },
      ],
    });
    const byId = new Map(u.variants.map((v) => [v.id, v]));
    expect(byId.get(m!.id)).toMatchObject({ price: 459900, stock: 4, isActive: true }); // stock ignored on edit
    expect(byId.get(l!.id)).toMatchObject({ isActive: false, isDefault: false });
    expect(u.variants.find((v) => v.sku === "FT-NVY-XL")).toMatchObject({ stock: 3, isActive: true });
    expect(u.totalStock).toBe(4 + 2 + 3);
    expect(u.minPrice).toBe(459900);
  });

  it("lets two variants swap SKUs and lets a new variant reuse a switched-off SKU only if it is edited away", () => {
    const p = create({ variants: sizeColour().slice(0, 2) });
    const [a, b] = p.variants;
    const u = update(p.id, {
      variants: [
        { id: a!.id, sku: b!.sku, optionValueIds: a!.optionValueIds },
        { id: b!.id, sku: a!.sku, optionValueIds: b!.optionValueIds },
      ],
    });
    expect(u.variants.find((v) => v.id === a!.id)!.sku).toBe(b!.sku);
    // A switched-off variant still owns its SKU.
    const e = err(() => update(p.id, { variants: [{ id: a!.id, sku: "NEW-1", optionValueIds: a!.optionValueIds }, { sku: a!.sku, optionValueIds: [opt.size.XL!, opt.colour.Black!] }] }));
    expect(e.code).toBe("SKU_TAKEN");
  });

  it("rejects a variant id from another product", () => {
    const p = create();
    const other = create({ name: "Other", variants: [{ sku: "OT-1" }] });
    const e = err(() => update(p.id, { variants: [{ id: other.variants[0]!.id, sku: "OT-1" }] }));
    expect(e.fields?.["variants.0.id"]).toBeDefined();
  });

  it("re-checks the sale price against a new price", () => {
    const p = create({ salePrice: 399900 });
    expect(err(() => update(p.id, { price: 399900 })).fields?.salePrice).toBeDefined();
    expect(update(p.id, { price: 459900, salePrice: null }).salePrice).toBeNull();
  });

  it("404s a missing product", () => {
    expect(err(() => update(12345, { name: "X" })).status).toBe(404);
  });
});

describe("duplicateProduct (FR-A2.1)", () => {
  it("copies as a draft with new slug and SKUs, no stock, same options and tags", () => {
    const tag = createTag(db, actor, { name: "Winter" });
    const p = create({ variants: sizeColour(), tagIds: [tag.id], status: "published", isFeatured: true, salePrice: 449900 });
    const copy = svc.duplicateProduct(db, actor, p.id);
    expect(copy.id).not.toBe(p.id);
    expect([copy.name, copy.slug, copy.status, copy.isFeatured]).toEqual(["Fleece Tracksuit (copy)", "fleece-tracksuit-copy", "draft", false]);
    expect(copy.salePrice).toBe(449900);
    expect(copy.variants.map((v) => [v.sku, v.stock])).toEqual([["FT-BLK-M-COPY", 0], ["FT-BLK-L-COPY", 0], ["FT-GRY-M-COPY", 0]]);
    expect(copy.variants.map((v) => v.optionValueIds)).toEqual(p.variants.map((v) => v.optionValueIds));
    expect(copy.tags.map((t) => t.id)).toEqual([tag.id]);
    expect(copy.totalStock).toBe(0);
    expect(svc.duplicateProduct(db, actor, p.id).variants[0]!.sku).toBe("FT-BLK-M-COPY-2");
  });
});

describe("deleteProduct (soft delete)", () => {
  it("hides the product, keeps the row and frees its slug and SKUs", () => {
    const p = create();
    svc.deleteProduct(db, actor, p.id);
    expect(err(() => svc.getProduct(db, p.id)).status).toBe(404);
    const row = db.select().from(products).where(eq(products.id, p.id)).get()!;
    expect(row.deletedAt).not.toBeNull();
    expect(row.status).toBe("hidden");
    expect(svc.listProducts(db, productListQuerySchema.parse({})).total).toBe(0);
    const again = create();
    expect([again.slug, again.variants[0]!.sku]).toEqual(["fleece-tracksuit", "FT-1"]);
    expect(err(() => svc.deleteProduct(db, actor, p.id)).status).toBe(404);
  });
});

describe("listProducts", () => {
  it("searches by name or SKU and filters by parent category, status and brand", () => {
    create({ variants: sizeColour(), status: "published" });
    const shirts = createCategory(db, actor, { name: "Shirts", parentId: menId }).id;
    create({ name: "Polo Shirt", categoryId: shirts, variants: [{ sku: "POLO-1" }] });
    const kids = createCategory(db, actor, { name: "Kids" }).id;
    create({ name: "Kids Hoodie", categoryId: kids, variants: [{ sku: "KH-1" }] });
    const list = (q: Record<string, unknown>) => svc.listProducts(db, productListQuerySchema.parse(q)).items.map((i) => i.name).sort();

    expect(list({ q: "polo" })).toEqual(["Polo Shirt"]);
    expect(list({ q: "gry" })).toEqual(["Fleece Tracksuit"]);
    expect(list({ q: "50%" })).toEqual([]);
    expect(list({ categoryId: String(menId) })).toEqual(["Fleece Tracksuit", "Polo Shirt"]);
    expect(list({ status: "published" })).toEqual(["Fleece Tracksuit"]);
    const all = svc.listProducts(db, productListQuerySchema.parse({ pageSize: "2" }));
    expect([all.total, all.items.length]).toEqual([3, 2]);
    expect(svc.listProducts(db, productListQuerySchema.parse({ q: "fleece" })).items[0]!.variantCount).toBe(3);
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import type { DB } from "@/server/db/client";
import { activityLog } from "@/server/db/schema";
import { createProduct, deleteProduct } from "@/server/services/products";
import * as tx from "@/server/services/taxonomy";
import { productInputSchema } from "@/shared/catalog";
import { makeActor } from "../setup/catalog";
import { createTestDb } from "../setup/db";

let db: DB;
let actor: ReturnType<typeof makeActor>;

beforeEach(() => {
  db = createTestDb();
  actor = makeActor(db);
});

const err = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e as { status: number; code: string; fields?: Record<string, string[]> };
  }
  throw new Error("expected an error");
};

function product(categoryId: number, extra: Partial<Parameters<typeof productInputSchema.parse>[0]> = {}) {
  return createProduct(
    db,
    actor,
    productInputSchema.parse({ name: "Fleece Tracksuit", categoryId, price: 499900, variants: [{ sku: `FT-${Math.random().toString(36).slice(2, 8)}` }], ...extra }),
  );
}

describe("categories (FR-2.1, FR-A2.6)", () => {
  it("creates a category with a slug from its name and logs it", () => {
    const men = tx.createCategory(db, actor, { name: "Men's Tracksuits" });
    expect(men.slug).toBe("mens-tracksuits");
    expect(men.parentId).toBeNull();
    const log = db.select().from(activityLog).all();
    expect(log.map((l) => l.action)).toEqual(["category.create"]);
  });

  it("allows one sub-level and rejects a third level", () => {
    const men = tx.createCategory(db, actor, { name: "Men" });
    const fleece = tx.createCategory(db, actor, { name: "Fleece", parentId: men.id });
    expect(fleece.parentId).toBe(men.id);
    const e = err(() => tx.createCategory(db, actor, { name: "Zipped", parentId: fleece.id }));
    expect(e.code).toBe("CATEGORY_TOO_DEEP");
    expect(e.fields?.parentId).toBeDefined();
  });

  it("won't move a category that has children under another, or under itself", () => {
    const men = tx.createCategory(db, actor, { name: "Men" });
    tx.createCategory(db, actor, { name: "Fleece", parentId: men.id });
    const women = tx.createCategory(db, actor, { name: "Women" });
    expect(err(() => tx.updateCategory(db, actor, men.id, { parentId: women.id })).code).toBe("CATEGORY_TOO_DEEP");
    expect(err(() => tx.updateCategory(db, actor, women.id, { parentId: women.id })).code).toBe("CATEGORY_TOO_DEEP");
  });

  it("returns a tree with children and product counts", () => {
    const men = tx.createCategory(db, actor, { name: "Men", sortOrder: 2 });
    const kids = tx.createCategory(db, actor, { name: "Kids", sortOrder: 1 });
    const fleece = tx.createCategory(db, actor, { name: "Fleece", parentId: men.id });
    product(fleece.id);
    const tree = tx.listCategoryTree(db);
    expect(tree.map((c) => c.name)).toEqual(["Kids", "Men"]);
    expect(tree[1]!.children.map((c) => [c.name, c.productCount])).toEqual([["Fleece", 1]]);
    expect(tree[0]!.id).toBe(kids.id);
  });

  it("rejects reserved slugs (cart, checkout, admin, …) and skips them when auto-generating", () => {
    for (const slug of ["cart", "checkout", "search", "account", "admin", "orders", "pages", "api"]) {
      const e = err(() => tx.createCategory(db, actor, { name: "X", slug }));
      expect(e.status, slug).toBe(422);
      expect(e.code).toBe("RESERVED_SLUG");
    }
    expect(tx.createCategory(db, actor, { name: "Cart" }).slug).toBe("cart-2");
  });

  it("keeps slugs unique: explicit duplicate is 409, auto gets -2", () => {
    tx.createCategory(db, actor, { name: "Men" });
    expect(tx.createCategory(db, actor, { name: "Men" }).slug).toBe("men-2");
    const e = err(() => tx.createCategory(db, actor, { name: "Gents", slug: "men" }));
    expect([e.status, e.code]).toEqual([409, "SLUG_TAKEN"]);
  });

  it("keeps the slug when renamed (stable URLs) unless a new slug is given", () => {
    const men = tx.createCategory(db, actor, { name: "Men" });
    expect(tx.updateCategory(db, actor, men.id, { name: "Gents" }).slug).toBe("men");
    expect(tx.updateCategory(db, actor, men.id, { slug: "gents" }).slug).toBe("gents");
  });

  it("refuses to delete a category with sub-categories or products", () => {
    const men = tx.createCategory(db, actor, { name: "Men" });
    const fleece = tx.createCategory(db, actor, { name: "Fleece", parentId: men.id });
    expect(err(() => tx.deleteCategory(db, actor, men.id)).code).toBe("CATEGORY_HAS_CHILDREN");
    product(fleece.id);
    expect(err(() => tx.deleteCategory(db, actor, fleece.id)).code).toBe("CATEGORY_IN_USE");
    const empty = tx.createCategory(db, actor, { name: "Empty" });
    tx.deleteCategory(db, actor, empty.id);
    expect(tx.listCategoryTree(db).find((c) => c.id === empty.id)).toBeUndefined();
  });

  it("reorders categories and moves a sub-category across parents while enforcing 1-level nesting", () => {
    const men = tx.createCategory(db, actor, { name: "Men", sortOrder: 0 });
    const women = tx.createCategory(db, actor, { name: "Women", sortOrder: 1 });
    const fleece = tx.createCategory(db, actor, { name: "Fleece", parentId: men.id, sortOrder: 0 });

    // Move Fleece under Women and swap Women before Men.
    const tree = tx.reorderCategories(db, actor, {
      items: [
        { id: women.id, parentId: null, sortOrder: 0 },
        { id: fleece.id, parentId: women.id, sortOrder: 0 },
        { id: men.id, parentId: null, sortOrder: 1 },
      ],
    });
    expect(tree.map((c) => c.name)).toEqual(["Women", "Men"]);
    expect(tree[0]!.children.map((c) => c.name)).toEqual(["Fleece"]);
    expect(tree[1]!.children).toEqual([]);

    // Trying to nest Men under Fleece (which is a sub-category) is rejected.
    expect(
      err(() =>
        tx.reorderCategories(db, actor, {
          items: [{ id: men.id, parentId: fleece.id, sortOrder: 0 }],
        }),
      ).code,
    ).toBe("CATEGORY_TOO_DEEP");
  });
});

describe("brands and tags", () => {
  it("creates, renames and deletes a brand; a brand in use can't be deleted", () => {
    const cat = tx.createCategory(db, actor, { name: "Men" });
    const brand = tx.createBrand(db, actor, { name: "Zain Wear" });
    expect(brand.slug).toBe("zain-wear");
    expect(tx.updateBrand(db, actor, brand.id, { name: "ZW" }).name).toBe("ZW");
    product(cat.id, { brandId: brand.id });
    expect(err(() => tx.deleteBrand(db, actor, brand.id)).code).toBe("BRAND_IN_USE");
    const other = tx.createBrand(db, actor, { name: "Other" });
    tx.deleteBrand(db, actor, other.id);
    expect(tx.listBrands(db).map((b) => b.name)).toEqual(["ZW"]);
  });

  it("refuses a second brand or tag with the same name, in any case or spacing", () => {
    const winter = tx.createTag(db, actor, { name: "Winter Sale" });
    expect(err(() => tx.createTag(db, actor, { name: " winter  sale " })).fields).toHaveProperty("name");
    const summer = tx.createTag(db, actor, { name: "Summer" });
    expect(err(() => tx.updateTag(db, actor, summer.id, { name: "WINTER SALE" })).fields).toHaveProperty("name");
    // Saving a tag under its own name is fine.
    expect(tx.updateTag(db, actor, winter.id, { name: "Winter sale" }).name).toBe("Winter sale");
    tx.createBrand(db, actor, { name: "Zain Wear" });
    expect(err(() => tx.createBrand(db, actor, { name: "zain wear" })).fields).toHaveProperty("name");
  });

  it("deleting a tag removes it from products", () => {
    const cat = tx.createCategory(db, actor, { name: "Men" });
    const winter = tx.createTag(db, actor, { name: "Winter" });
    const p = product(cat.id, { tagIds: [winter.id] });
    expect(p.tags.map((t) => t.slug)).toEqual(["winter"]);
    tx.deleteTag(db, actor, winter.id);
    expect(tx.listTags(db)).toEqual([]);
  });
});

describe("attributes and values (FR-4.3)", () => {
  it("creates Size and Colour with values; value slugs are unique per attribute only", () => {
    const size = tx.createAttribute(db, actor, { name: "Size", kind: "size" });
    const colour = tx.createAttribute(db, actor, { name: "Colour", kind: "color" });
    tx.createAttributeValue(db, actor, size.id, { value: "M" });
    const black = tx.createAttributeValue(db, actor, colour.id, { value: "Black", colorHex: "#111111" });
    expect(black.colorHex).toBe("#111111");
    // Same value name under another attribute is fine; under the same one it gets -2.
    expect(tx.createAttributeValue(db, actor, size.id, { value: "Black" }).slug).toBe("black");
    expect(tx.createAttributeValue(db, actor, colour.id, { value: "Black" }).slug).toBe("black-2");
    expect(err(() => tx.createAttributeValue(db, actor, colour.id, { value: "Jet", slug: "black" })).code).toBe("SLUG_TAKEN");
    const list = tx.listAttributes(db);
    expect(list.map((a) => [a.name, a.values.length])).toEqual([["Colour", 2], ["Size", 2]]);
  });

  it("won't delete a value or attribute used by a variant", () => {
    const cat = tx.createCategory(db, actor, { name: "Men" });
    const size = tx.createAttribute(db, actor, { name: "Size", kind: "size" });
    const m = tx.createAttributeValue(db, actor, size.id, { value: "M" });
    const l = tx.createAttributeValue(db, actor, size.id, { value: "L" });
    product(cat.id, { variants: [{ sku: "FT-M", optionValueIds: [m.id] }] });
    expect(err(() => tx.deleteAttributeValue(db, actor, size.id, m.id)).code).toBe("VALUE_IN_USE");
    expect(err(() => tx.deleteAttribute(db, actor, size.id)).code).toBe("ATTRIBUTE_IN_USE");
    tx.deleteAttributeValue(db, actor, size.id, l.id);
    expect(tx.listAttributes(db)[0]!.values.map((v) => v.value)).toEqual(["M"]);
  });

  it("lists tags with live product counts", () => {
    const cat = tx.createCategory(db, actor, { name: "Men" });
    const winter = tx.createTag(db, actor, { name: "Winter" });
    tx.createTag(db, actor, { name: "Unused" });
    product(cat.id, { name: "A", slug: "a", tagIds: [winter.id] });
    const gone = product(cat.id, { name: "B", slug: "b", tagIds: [winter.id] });
    deleteProduct(db, actor, gone.id);
    expect(tx.listTagsWithCounts(db).map((t) => [t.name, t.productCount])).toEqual([["Unused", 0], ["Winter", 1]]);
  });

  it("lists brands with live product counts", () => {
    const cat = tx.createCategory(db, actor, { name: "Men" });
    const zw = tx.createBrand(db, actor, { name: "ZW" });
    tx.createBrand(db, actor, { name: "Empty" });
    product(cat.id, { name: "A", slug: "a", brandId: zw.id });
    const gone = product(cat.id, { name: "B", slug: "b", brandId: zw.id });
    deleteProduct(db, actor, gone.id);
    expect(tx.listBrandsWithCounts(db).map((b) => [b.name, b.productCount])).toEqual([["Empty", 0], ["ZW", 1]]);
  });

  it("deletes a value or attribute once only deleted products used it", () => {
    const cat = tx.createCategory(db, actor, { name: "Men" });
    const size = tx.createAttribute(db, actor, { name: "Size", kind: "size" });
    const m = tx.createAttributeValue(db, actor, size.id, { value: "M" });
    const l = tx.createAttributeValue(db, actor, size.id, { value: "L" });
    const gone = product(cat.id, { name: "Old", slug: "old", variants: [{ sku: "OLD-M", optionValueIds: [m.id] }, { sku: "OLD-L", optionValueIds: [l.id] }] });
    const live = product(cat.id, { name: "Live", slug: "live", variants: [{ sku: "LIVE-L", optionValueIds: [l.id] }] });
    deleteProduct(db, actor, gone.id);
    tx.deleteAttributeValue(db, actor, size.id, m.id); // only the deleted product used M
    expect(err(() => tx.deleteAttributeValue(db, actor, size.id, l.id)).code).toBe("VALUE_IN_USE"); // L is still live
    expect(err(() => tx.deleteAttribute(db, actor, size.id)).code).toBe("ATTRIBUTE_IN_USE");
    deleteProduct(db, actor, live.id);
    tx.deleteAttribute(db, actor, size.id);
    expect(tx.listAttributes(db)).toEqual([]);
  });

  it("404s a value that belongs to another attribute", () => {
    const size = tx.createAttribute(db, actor, { name: "Size" });
    const colour = tx.createAttribute(db, actor, { name: "Colour" });
    const black = tx.createAttributeValue(db, actor, colour.id, { value: "Black" });
    expect(err(() => tx.updateAttributeValue(db, actor, size.id, black.id, { value: "X" })).status).toBe(404);
  });
});

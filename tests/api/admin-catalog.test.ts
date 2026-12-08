import { beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { activityLog } from "@/server/db/schema";
import { seedAttributes } from "@/server/db/seed/attributes";
import { authed, createUser, signIn } from "../setup/auth";

let admin: string;

beforeEach(async () => {
  seedAttributes(getDb());
  await createUser("admin");
  admin = await signIn("admin@zainwear.test");
});

const call = (cookie: string, method: string, path: string, body?: unknown) =>
  app.request(`/api/admin${path}`, authed(cookie, { method, body: body === undefined ? undefined : JSON.stringify(body) }));

async function json<T = any>(res: Response, status: number): Promise<T> {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  return (text ? JSON.parse(text) : null) as T;
}

async function options() {
  const { attributes } = await json(await call(admin, "GET", "/attributes"), 200);
  const ids = (slug: string) =>
    Object.fromEntries(attributes.find((a: any) => a.slug === slug).values.map((v: any) => [v.value, v.id])) as Record<string, number>;
  return { size: ids("size"), colour: ids("colour") };
}

describe("admin catalog API — permissions (FR-A8.1)", () => {
  it("401 when signed out", async () => {
    expect((await app.request("/api/admin/products")).status).toBe(401);
  });

  it("staff can read the catalog and low stock but not change it; customers get nothing", async () => {
    await createUser("staff", "staff@zainwear.test");
    await createUser("customer", "c@zainwear.test");
    const staff = await signIn("staff@zainwear.test");
    const customer = await signIn("c@zainwear.test");
    for (const path of ["/products", "/categories", "/brands", "/tags", "/attributes", "/inventory/low-stock"]) {
      expect((await call(staff, "GET", path)).status, path).toBe(200);
      expect((await call(customer, "GET", path)).status, path).toBe(403);
    }
    const res = await call(staff, "POST", "/categories", { name: "Men" });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("FORBIDDEN");
    expect((await call(staff, "PATCH", "/variants/1/stock", { delta: 1 })).status).toBe(403);
  });

  it("rejects cross-site form-style writes (CSRF); JSON from another site needs a CORS preflight we never allow", async () => {
    for (const type of ["text/plain", "application/x-www-form-urlencoded"]) {
      const res = await app.request("/api/admin/categories", {
        method: "POST",
        headers: { cookie: admin, origin: "https://evil.example", "content-type": type },
        body: JSON.stringify({ name: "Men" }),
      });
      expect(res.status, type).toBe(403);
    }
    const preflight = await app.request("/api/admin/categories", {
      method: "OPTIONS",
      headers: { origin: "https://evil.example", "access-control-request-method": "POST" },
    });
    expect(preflight.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("admin catalog API — taxonomy and products", () => {
  it("full flow: categories, brand, tag, product with variants, stock, duplicate, delete", async () => {
    const men = await json(await call(admin, "POST", "/categories", { name: "Men" }), 201);
    const fleece = await json(await call(admin, "POST", "/categories", { name: "Fleece", parentId: men.id }), 201);
    const tooDeep = await json(await call(admin, "POST", "/categories", { name: "X", parentId: fleece.id }), 422);
    expect(tooDeep.error).toMatchObject({ code: "CATEGORY_TOO_DEEP", fields: { parentId: expect.any(Array) } });
    const reserved = await json(await call(admin, "POST", "/categories", { name: "Checkout", slug: "checkout" }), 422);
    expect(reserved.error.code).toBe("RESERVED_SLUG");
    const { categories } = await json(await call(admin, "GET", "/categories"), 200);
    expect(categories[0].children[0].slug).toBe("fleece");

    const brand = await json(await call(admin, "POST", "/brands", { name: "Zain Wear" }), 201);
    const tag = await json(await call(admin, "POST", "/tags", { name: "Winter" }), 201);
    const opt = await options();

    const product = await json(
      await call(admin, "POST", "/products", {
        name: "Fleece Tracksuit",
        categoryId: fleece.id,
        brandId: brand.id,
        tagIds: [tag.id],
        price: 499900,
        salePrice: 449900,
        status: "published",
        descriptionHtml: "<p>Warm</p><script>alert(1)</script>",
        variants: [
          { sku: "ft-blk-m", optionValueIds: [opt.size.M, opt.colour.Black], stock: 3 },
          { sku: "ft-blk-l", optionValueIds: [opt.size.L, opt.colour.Black], stock: 8 },
        ],
      }),
      201,
    );
    expect(product).toMatchObject({ slug: "fleece-tracksuit", descriptionHtml: "<p>Warm</p>", totalStock: 11, status: "published" });
    expect(product.variants.map((v: any) => v.sku)).toEqual(["FT-BLK-M", "FT-BLK-L"]);

    // Money is integer paisa; client totals/prices that aren't in the schema are ignored.
    const bad = await json(await call(admin, "POST", "/products", { name: "X", categoryId: fleece.id, price: 4999.5, variants: [] }), 422);
    expect(bad.error.code).toBe("VALIDATION_ERROR");
    expect(Object.keys(bad.error.fields)).toEqual(expect.arrayContaining(["price", "variants"]));

    const dupSku = await json(
      await call(admin, "POST", "/products", { name: "Other", categoryId: fleece.id, price: 100000, variants: [{ sku: "FT-BLK-M" }] }),
      409,
    );
    expect(dupSku.error).toMatchObject({ code: "SKU_TAKEN", fields: { "variants.0.sku": expect.any(Array) } });

    const patched = await json(await call(admin, "PATCH", `/products/${product.id}`, { isFeatured: true, gstPercent: 18 }), 200);
    expect([patched.isFeatured, patched.gstPercent]).toEqual([true, 18]);

    const m = product.variants[0];
    const adjusted = await json(await call(admin, "PATCH", `/variants/${m.id}/stock`, { delta: -1, note: "Damaged" }), 200);
    expect(adjusted).toMatchObject({ stock: 2, delta: -1 });
    const tooMany = await json(await call(admin, "PATCH", `/variants/${m.id}/stock`, { delta: -5 }), 422);
    expect(tooMany.error.code).toBe("INSUFFICIENT_STOCK");
    const { movements } = await json(await call(admin, "GET", `/variants/${m.id}/stock-movements`), 200);
    expect(movements.map((x: any) => [x.reason, x.delta, x.stockAfter])).toEqual([
      ["admin_adjust", -1, 2],
      ["initial", 3, 3],
    ]);
    const low = await json(await call(admin, "GET", "/inventory/low-stock"), 200);
    expect(low.items.map((i: any) => i.sku)).toEqual(["FT-BLK-M"]);

    const list = await json(await call(admin, "GET", "/products?q=blk-l"), 200);
    expect(list.items.map((i: any) => i.name)).toEqual(["Fleece Tracksuit"]);

    const copy = await json(await call(admin, "POST", `/products/${product.id}/duplicate`), 201);
    expect([copy.status, copy.slug, copy.totalStock]).toEqual(["draft", "fleece-tracksuit-copy", 0]);

    expect((await call(admin, "DELETE", `/products/${copy.id}`)).status).toBe(204);
    expect((await call(admin, "GET", `/products/${copy.id}`)).status).toBe(404);
    expect((await json(await call(admin, "DELETE", `/categories/${fleece.id}`), 409)).error.code).toBe("CATEGORY_IN_USE");

    const actions = getDb().select().from(activityLog).all().map((l) => l.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        "category.create",
        "brand.create",
        "tag.create",
        "product.create",
        "product.update",
        "stock.adjust",
        "product.duplicate",
        "product.delete",
      ]),
    );
  });

  it("manages attribute values over HTTP", async () => {
    const size = await json(await call(admin, "POST", "/attributes", { name: "Fit", kind: "other" }), 201);
    const slim = await json(await call(admin, "POST", `/attributes/${size.id}/values`, { value: "Slim" }), 201);
    const renamed = await json(await call(admin, "PATCH", `/attributes/${size.id}/values/${slim.id}`, { value: "Slim fit" }), 200);
    expect([renamed.value, renamed.slug]).toEqual(["Slim fit", "slim"]);
    const badHex = await json(await call(admin, "POST", `/attributes/${size.id}/values`, { value: "Red", colorHex: "red" }), 422);
    expect(badHex.error.fields.colorHex).toBeDefined();
    expect((await call(admin, "DELETE", `/attributes/${size.id}/values/${slim.id}`)).status).toBe(204);
    expect((await call(admin, "DELETE", `/attributes/${size.id}`)).status).toBe(204);
  });

  it("counts products using each value and reorders values (FR-A2.2)", async () => {
    const cat = await json(await call(admin, "POST", "/categories", { name: "Men" }), 201);
    const opt = await options();
    await json(
      await call(admin, "POST", "/products", {
        name: "Counted Tracksuit",
        categoryId: cat.id,
        price: 100000,
        variants: [
          { sku: "CT-M-BLK", optionValueIds: [opt.size.M, opt.colour.Black], stock: 1 },
          { sku: "CT-L-BLK", optionValueIds: [opt.size.L, opt.colour.Black], stock: 1 },
        ],
      }),
      201,
    );
    const { attributes } = await json(await call(admin, "GET", "/attributes"), 200);
    const size = attributes.find((a: any) => a.slug === "size");
    const colour = attributes.find((a: any) => a.slug === "colour");
    expect([size.productCount, size.variantCount]).toEqual([1, 2]);
    expect(colour.values.find((v: any) => v.value === "Black")).toMatchObject({ productCount: 1, variantCount: 2 });
    expect(size.values.find((v: any) => v.value === "M")).toMatchObject({ productCount: 1, variantCount: 1 });
    expect(size.values.find((v: any) => v.value === "S")).toMatchObject({ productCount: 0, variantCount: 0 });

    const reversed = size.values.map((v: any) => v.id).reverse();
    const saved = await json(await call(admin, "PATCH", `/attributes/${size.id}/values-order`, { ids: reversed }), 200);
    expect(saved.values.map((v: any) => v.id)).toEqual(reversed);
    // A list that doesn't match the option type's values is refused.
    const partial = await json(await call(admin, "PATCH", `/attributes/${size.id}/values-order`, { ids: reversed.slice(1) }), 422);
    expect(partial.error.code).toBe("VALIDATION_ERROR");
    await createUser("staff");
    const staffCookie = await signIn("staff@zainwear.test");
    expect((await call(staffCookie, "PATCH", `/attributes/${size.id}/values-order`, { ids: reversed })).status).toBe(403);
  });

  it("404 with the standard error shape for a missing product", async () => {
    const body = await json(await call(admin, "GET", "/products/9999"), 404);
    expect(body).toEqual({ error: { code: "NOT_FOUND", message: "That product doesn't exist." } });
  });
});

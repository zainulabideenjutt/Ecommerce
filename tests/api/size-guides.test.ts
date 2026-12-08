import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { activityLog } from "@/server/db/schema";
import { seedAttributes } from "@/server/db/seed/attributes";
import { authed, createUser, signIn } from "../setup/auth";

// FR-4.3, FR-A2.7: admin-managed size guides, resolved product → category → parent.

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

const guide = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  columns: ["Chest", "Length"],
  rows: [
    { size: "M", values: [96, 68.25] },
    { size: "L", values: [101.6, null] },
  ],
  fitNote: "Regular fit.",
  howToMeasureHtml: "<p>Measure around the chest.</p><script>alert(1)</script>",
  ...extra,
});

async function setupProduct() {
  const men = await json(await call(admin, "POST", "/categories", { name: "Men" }), 201);
  const fleece = await json(await call(admin, "POST", "/categories", { name: "Fleece", parentId: men.id }), 201);
  const { attributes } = await json(await call(admin, "GET", "/attributes"), 200);
  const sizeM = attributes.find((a: any) => a.slug === "size").values.find((v: any) => v.value === "M").id;
  const product = await json(
    await call(admin, "POST", "/products", {
      name: "Guide Tracksuit",
      categoryId: fleece.id,
      price: 499900,
      status: "published",
      variants: [{ sku: "sg-m", optionValueIds: [sizeM], stock: 3 }],
    }),
    201,
  );
  return { men, fleece, product };
}

const publicGuide = async (slug: string) =>
  (await json(await app.request(`/api/products/${slug}`), 200)).sizeGuide as null | { name: string; rows: unknown[]; howToMeasureHtml: string };

describe("size guides API (FR-A2.7)", () => {
  it("creates, reads, updates and deletes a guide; sanitises text; logs every change", async () => {
    const created = await json(await call(admin, "POST", "/size-guides", guide("Men's Tracksuit")), 201);
    expect(created).toMatchObject({ name: "Men's Tracksuit", columns: ["Chest", "Length"], fitNote: "Regular fit." });
    expect(created.rows[0]).toEqual({ size: "M", values: [96, 68.3] });
    expect(created.howToMeasureHtml).not.toContain("<script");

    const { sizeGuides } = await json(await call(admin, "GET", "/size-guides"), 200);
    expect(sizeGuides).toEqual([expect.objectContaining({ id: created.id, sizes: ["M", "L"], categoryCount: 0, productCount: 0 })]);

    const updated = await json(
      await call(admin, "PATCH", `/size-guides/${created.id}`, { columns: ["Chest"], rows: [{ size: "S", values: [90] }], fitNote: "" }),
      200,
    );
    expect(updated).toMatchObject({ columns: ["Chest"], rows: [{ size: "S", values: [90] }], fitNote: null, name: "Men's Tracksuit" });

    await json(await call(admin, "DELETE", `/size-guides/${created.id}`), 204);
    await json(await call(admin, "GET", `/size-guides/${created.id}`), 404);

    const actions = getDb()
      .select({ action: activityLog.action })
      .from(activityLog)
      .where(eq(activityLog.entityType, "size_guide"))
      .all()
      .map((r) => r.action);
    expect(actions).toEqual(["size_guide.create", "size_guide.update", "size_guide.delete"]);
  });

  it("validates the table shape", async () => {
    const mismatch = await json(await call(admin, "POST", "/size-guides", guide("X", { rows: [{ size: "M", values: [1] }] })), 422);
    expect(mismatch.error.fields).toHaveProperty(["rows.0.values"]);
    const dupes = await json(
      await call(admin, "POST", "/size-guides", guide("X", { columns: ["Chest", "chest"], rows: [{ size: "M", values: [1, 2] }, { size: "m", values: [1, 2] }] })),
      422,
    );
    expect(Object.keys(dupes.error.fields)).toEqual(expect.arrayContaining(["columns.1", "rows.1.size"]));
    await json(await call(admin, "POST", "/size-guides", guide("X", { rows: [] })), 422);
    await json(await call(admin, "PATCH", "/size-guides/999", { name: "Y" }), 404);
    await json(await call(admin, "PATCH", "/size-guides/999", { columns: ["Chest"] }), 422);
  });

  it("product override beats category, category beats parent; none hides the guide; delete clears links", async () => {
    const { men, fleece, product } = await setupProduct();
    expect(await publicGuide(product.slug)).toBeNull();

    const parentGuide = await json(await call(admin, "POST", "/size-guides", guide("Parent guide")), 201);
    const catGuide = await json(await call(admin, "POST", "/size-guides", guide("Category guide")), 201);
    const ownGuide = await json(await call(admin, "POST", "/size-guides", guide("Product guide")), 201);

    await json(await call(admin, "PATCH", `/categories/${men.id}`, { sizeGuideId: parentGuide.id }), 200);
    expect((await publicGuide(product.slug))?.name).toBe("Parent guide");

    await json(await call(admin, "PATCH", `/categories/${fleece.id}`, { sizeGuideId: catGuide.id }), 200);
    expect((await publicGuide(product.slug))?.name).toBe("Category guide");

    await json(await call(admin, "PATCH", `/products/${product.id}`, { sizeGuideId: ownGuide.id }), 200);
    const shown = await publicGuide(product.slug);
    expect(shown).toMatchObject({ name: "Product guide", rows: [{ size: "M", values: [96, 68.3] }, { size: "L", values: [101.6, null] }] });
    expect(shown!.howToMeasureHtml).not.toContain("<script");

    const detail = await json(await call(admin, "GET", `/size-guides/${catGuide.id}`), 200);
    expect(detail.usedBy.categories).toEqual([{ id: fleece.id, name: "Fleece", parentName: "Men" }]);
    const list = (await json(await call(admin, "GET", "/size-guides"), 200)).sizeGuides;
    expect(list.find((g: any) => g.id === ownGuide.id)).toMatchObject({ productCount: 1 });

    await json(await call(admin, "DELETE", `/size-guides/${ownGuide.id}`), 204);
    expect((await publicGuide(product.slug))?.name).toBe("Category guide");

    await json(await call(admin, "PATCH", `/products/${product.id}`, { sizeGuideId: 99999 }), 422);
    await json(await call(admin, "PATCH", `/categories/${fleece.id}`, { sizeGuideId: 99999 }), 404);
  });

  it("staff need catalog.attributes to change guides but can read them", async () => {
    await createUser("staff", "staff@zainwear.test", ["catalog.products"]);
    const staff = await signIn("staff@zainwear.test");
    await json(await call(staff, "GET", "/size-guides"), 200);
    await json(await call(staff, "POST", "/size-guides", guide("Nope")), 403);

    await createUser("staff", "staff2@zainwear.test", ["catalog.attributes"]);
    const staff2 = await signIn("staff2@zainwear.test");
    await json(await call(staff2, "POST", "/size-guides", guide("Yes")), 201);
  });
});

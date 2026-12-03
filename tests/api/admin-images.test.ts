import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getQueue } from "@/server/queue";
import { jobHandlers } from "@/server/queue/handlers";
import { setStorage } from "@/server/storage";
import { authed, createUser, ORIGIN, signIn } from "../setup/auth";
import { photo, tempStorage } from "../setup/images";

let admin: string;
let cleanup: () => void;
let productId: number;

beforeEach(async () => {
  const temp = tempStorage();
  setStorage(temp.storage);
  cleanup = temp.cleanup;
  await createUser("admin");
  admin = await signIn("admin@zainwear.test");
  const cat = await (await app.request("/api/admin/categories", authed(admin, { method: "POST", body: JSON.stringify({ name: "Men" }) }))).json();
  const res = await app.request(
    "/api/admin/products",
    authed(admin, { method: "POST", body: JSON.stringify({ name: "Fleece", categoryId: cat.id, price: 499900, variants: [{ sku: "F-1" }] }) }),
  );
  productId = (await res.json()).id;
});
afterEach(() => {
  setStorage(undefined);
  cleanup();
});

async function upload(cookie: string, path: string, field: string, files: Array<{ data: Uint8Array; name: string; type?: string }>) {
  const form = new FormData();
  for (const f of files) form.append(field, new File([f.data as BlobPart], f.name, { type: f.type ?? "image/jpeg" }));
  return app.request(`/api/admin${path}`, { method: "POST", body: form, headers: { cookie, origin: ORIGIN } });
}

describe("photo upload API", () => {
  it("uploads photos as multipart, processes them in the queue, then reorders and deletes", async () => {
    const res = await upload(admin, `/products/${productId}/images`, "files", [
      { name: "a.jpg", data: await photo(1200, 1500) },
      { name: "b.jpg", data: await photo(800, 800) },
    ]);
    expect(res.status).toBe(201);
    const { images } = await res.json();
    expect(images.map((i: { status: string }) => i.status)).toEqual(["processing", "processing"]);

    await getQueue().process(jobHandlers);
    const product = await (await app.request(`/api/admin/products/${productId}`, authed(admin))).json();
    expect(product.images.map((i: { status: string }) => i.status)).toEqual(["ready", "ready"]);

    const ids = images.map((i: { id: number }) => i.id).reverse();
    const reordered = await app.request(`/api/admin/products/${productId}/images/order`, authed(admin, { method: "PATCH", body: JSON.stringify({ ids }) }));
    expect((await reordered.json()).images.map((i: { id: number }) => i.id)).toEqual(ids);

    expect((await app.request(`/api/admin/product-images/${ids[0]}`, authed(admin, { method: "DELETE" }))).status).toBe(204);
    const after = await (await app.request(`/api/admin/products/${productId}/images`, authed(admin))).json();
    expect(after.images).toHaveLength(1);
  });

  it("rejects a file that isn't a photo, whatever its name and type say", async () => {
    const res = await upload(admin, `/products/${productId}/images`, "files", [
      { name: "evil.jpg", data: new TextEncoder().encode("<html><script>alert(1)</script></html>"), type: "image/jpeg" },
    ]);
    expect(res.status).toBe(422);
    expect((await res.json()).error.fields.files[0]).toMatch(/isn't a JPG, PNG, WebP or AVIF/);
  });

  it("staff can't upload; cross-site uploads are blocked", async () => {
    await createUser("staff", "s@zainwear.test");
    const staff = await signIn("s@zainwear.test");
    expect((await upload(staff, `/products/${productId}/images`, "files", [{ name: "a.jpg", data: await photo(50, 50) }])).status).toBe(403);
    const form = new FormData();
    form.append("files", new File([(await photo(50, 50)) as BlobPart], "a.jpg", { type: "image/jpeg" }));
    const res = await app.request(`/api/admin/products/${productId}/images`, { method: "POST", body: form, headers: { cookie: admin, origin: "https://evil.example" } });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("FORBIDDEN"); // standard error shape
  });

  it("sets a category image and a brand logo", async () => {
    const { categories } = await (await app.request("/api/admin/categories", authed(admin))).json();
    expect((await upload(admin, `/categories/${categories[0].id}/image`, "file", [{ name: "c.jpg", data: await photo(600, 400) }])).status).toBe(202);
    const brand = await (await app.request("/api/admin/brands", authed(admin, { method: "POST", body: JSON.stringify({ name: "ZW" }) }))).json();
    expect((await upload(admin, `/brands/${brand.id}/logo`, "file", [{ name: "l.png", data: await photo(300, 100, "png"), type: "image/png" }])).status).toBe(202);
    await getQueue().process(jobHandlers);
    const after = await (await app.request("/api/admin/categories", authed(admin))).json();
    expect(after.categories[0].imagePath).toMatch(/^categories\//);
    expect((await app.request(`/api/admin/categories/${categories[0].id}/image`, authed(admin, { method: "DELETE" }))).status).toBe(204);
  });

  it("duplicates a product together with its photos", async () => {
    await upload(admin, `/products/${productId}/images`, "files", [{ name: "a.jpg", data: await photo(300, 300) }]);
    await getQueue().process(jobHandlers);
    const copy = await (await app.request(`/api/admin/products/${productId}/duplicate`, authed(admin, { method: "POST" }))).json();
    expect(copy.images).toHaveLength(1);
    await getQueue().process(jobHandlers);
    const fresh = await (await app.request(`/api/admin/products/${copy.id}`, authed(admin))).json();
    expect(fresh.images[0].status).toBe("ready");
  });
});

describe("low-stock threshold (FR-A2.4)", () => {
  it("admin changes the threshold; staff can't", async () => {
    const res = await app.request("/api/admin/inventory/threshold", authed(admin, { method: "PATCH", body: JSON.stringify({ threshold: 0 }) }));
    expect(res.status).toBe(200);
    expect((await res.json()).threshold).toBe(0);
    await createUser("staff", "s@zainwear.test");
    const staff = await signIn("s@zainwear.test");
    expect((await app.request("/api/admin/inventory/threshold", authed(staff, { method: "PATCH", body: JSON.stringify({ threshold: 3 }) }))).status).toBe(403);
  });
});

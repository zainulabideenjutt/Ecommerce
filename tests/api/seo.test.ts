import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { categories, pages, products } from "@/server/db/schema";
import { seedSettings } from "@/server/db/seed/settings";
import { resetEnvCache } from "@/server/lib/env";
import { createProduct } from "@/server/services/products";
import { largestImage, listSitemapUrls, plainExcerpt, ROBOTS_DISALLOW, shareMetadata, siteUrl } from "@/server/services/seo";
import { setSettings } from "@/server/services/settings";
import { createCategory } from "@/server/services/taxonomy";
import { productInputSchema } from "@/shared/catalog";
import type { StoreSettings } from "@/shared/content";
import type { PublicStoreConfig } from "@/shared/settings";
import { authed, createUser, ORIGIN, signIn } from "../setup/auth";
import { makeActor } from "../setup/catalog";

// Phase 19: sitemap, robots, share tags (NFR-10) and the analytics IDs in Settings (NFR-11).

beforeAll(() => resetEnvCache());

let admin: string;
let staff: string;

beforeEach(async () => {
  seedSettings(getDb());
  await createUser("admin");
  await createUser("staff");
  admin = await signIn("admin@zainwear.test");
  staff = await signIn("staff@zainwear.test");
});

function product(categoryId: number, name: string, status: "draft" | "published" | "hidden" = "published") {
  const db = getDb();
  return createProduct(
    db,
    makeActor(db),
    productInputSchema.parse({ name, categoryId, price: 249_900, status, variants: [{ sku: `SEO-${name.replace(/\W+/g, "-")}`, stock: 5 }] }),
  );
}

describe("sitemap (NFR-10)", () => {
  it("lists published products in visible categories only, with absolute URLs", () => {
    const db = getDb();
    const actor = makeActor(db);
    const men = createCategory(db, actor, { name: "Men Tracksuits" });
    const hiddenCat = createCategory(db, actor, { name: "Old Stock" });
    db.update(categories).set({ isActive: false }).where(eq(categories.id, hiddenCat.id)).run();

    const live = product(men.id, "Navy Zip Up");
    product(men.id, "Draft Jogger", "draft");
    product(men.id, "Hidden Hoodie", "hidden");
    const deleted = product(men.id, "Deleted Set");
    db.update(products).set({ deletedAt: Date.now() }).where(eq(products.id, deleted.id)).run();
    product(hiddenCat.id, "Old Track");

    db.insert(pages).values([
      { slug: "about-us", title: "About us", bodyHtml: "<p>Hi</p>", isPublished: true, createdAt: 1, updatedAt: 1 },
      { slug: "secret", title: "Secret", bodyHtml: "<p>x</p>", isPublished: false, createdAt: 1, updatedAt: 1 },
    ]).run();

    const urls = listSitemapUrls(db).map((u) => u.url);
    const base = siteUrl();
    expect(urls).toContain(`${base}/`);
    expect(urls).toContain(`${base}/shop`);
    expect(urls).toContain(`${base}/men-tracksuits`);
    expect(urls).toContain(`${base}/men-tracksuits/${live.slug}`);
    expect(urls).toContain(`${base}/pages/about-us`);
    expect(urls.filter((u) => u.includes("/men-tracksuits/"))).toHaveLength(1);
    for (const hidden of ["draft-jogger", "hidden-hoodie", "deleted-set", "old-track", "old-stock", "/pages/secret"]) {
      expect(urls.some((u) => u.includes(hidden)), hidden).toBe(false);
    }
    expect(urls.every((u) => u.startsWith(`${base}/`))).toBe(true);
  });
});

describe("share tags (NFR-10)", () => {
  it("builds canonical, og:* and a twitter card; falls back to the store logo picture", () => {
    const db = getDb();
    setSettings(db, { "store.name": "Zain Wear", "store.logo_key": "logo/abc" });
    const meta = shareMetadata(db, { title: "Navy Zip Up", description: "Soft fleece", path: "/men/navy-zip-up" });
    expect(meta.alternates).toEqual({ canonical: "/men/navy-zip-up" });
    expect(meta.openGraph).toMatchObject({
      siteName: "Zain Wear",
      locale: "en_PK",
      url: "/men/navy-zip-up",
      title: "Navy Zip Up",
      description: "Soft fleece",
      images: [{ url: "/uploads/logo/abc-320.webp" }],
    });
    expect(meta.twitter).toMatchObject({ card: "summary_large_image" });

    const own = shareMetadata(db, { title: "X", path: "/x", image: "/uploads/p-1024.webp" });
    expect(own.openGraph).toMatchObject({ images: [{ url: "/uploads/p-1024.webp" }] });
  });

  it("picks the largest picture and writes plain-text descriptions", () => {
    expect(largestImage({ src: "/a-640.webp", srcSet: "/a-320.webp 320w, /a-640.webp 640w, /a-1024.webp 1024w" })).toBe("/a-1024.webp");
    expect(largestImage(null)).toBeNull();
    expect(plainExcerpt("<p>Soft&nbsp;fleece &amp; <strong>zip</strong></p><script>x()</script>")).toBe("Soft fleece & zip");
    const long = plainExcerpt(`<p>${"word ".repeat(80)}</p>`);
    expect(long.length).toBeLessThanOrEqual(160);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("robots.txt", () => {
  it("keeps admin, API, cart, checkout, account and search out of the index", () => {
    expect(ROBOTS_DISALLOW).toEqual(expect.arrayContaining(["/admin", "/api/", "/cart", "/checkout", "/account", "/search"]));
  });
});

describe("analytics IDs in Settings → Store (NFR-11)", () => {
  type ErrorBody = { error: { code: string; fields?: Record<string, string[]> } };
  const api = (method: string, path: string, body?: unknown, cookie = admin) =>
    app.request(path, authed(cookie, { method, body: body === undefined ? undefined : JSON.stringify(body) }));

  it("saves valid IDs, exposes them to the storefront and clears them", async () => {
    const res = await api("PATCH", "/api/admin/settings/store", { ga4Id: " g-ab12cd34ef ", metaPixelId: "123456789012345" });
    expect(res.status).toBe(200);
    const saved = (await res.json()) as StoreSettings;
    expect(saved).toMatchObject({ ga4Id: "G-AB12CD34EF", metaPixelId: "123456789012345" });

    const pub = await app.request("/api/store/config", { headers: { Origin: ORIGIN } });
    expect(((await pub.json()) as PublicStoreConfig).analytics).toEqual({ ga4Id: "G-AB12CD34EF", metaPixelId: "123456789012345" });

    const cleared = (await (await api("PATCH", "/api/admin/settings/store", { ga4Id: null, metaPixelId: null })).json()) as StoreSettings;
    expect(cleared).toMatchObject({ ga4Id: null, metaPixelId: null });
  });

  it("rejects malformed IDs with friendly messages, and staff can't change them", async () => {
    const bad = await api("PATCH", "/api/admin/settings/store", { ga4Id: "UA-12345-1", metaPixelId: "12ab<script>" });
    expect(bad.status).toBe(422);
    const body = (await bad.json()) as ErrorBody;
    expect(body.error.fields?.ga4Id?.[0]).toMatch(/starts with G-/);
    expect(body.error.fields?.metaPixelId?.[0]).toMatch(/numbers only/);

    const denied = await api("PATCH", "/api/admin/settings/store", { ga4Id: "G-AB12CD34EF" }, staff);
    expect(denied.status).toBe(403);
  });
});

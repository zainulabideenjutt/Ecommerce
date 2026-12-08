import { and, asc, eq, inArray, isNotNull, isNull, max, sql } from "drizzle-orm";
import type { z } from "zod";
import { imageSources, type ImageSources } from "@/shared/images";
import type {
  bannerInputSchema,
  bannerUpdateSchema,
  homeSectionsUpdateSchema,
  StorefrontBanner,
  StorefrontCategory,
  StorefrontHomeData,
  StorefrontHomeSection,
  StorefrontProductCard,
} from "@/shared/storefront";
import { isProductSection } from "@/shared/storefront";
import { computeEffectivePrice } from "./storefront-catalog";
import type { Conn, DB } from "../db/client";
import { banners, homeSectionProducts, homeSections, productImages, products } from "../db/schema";
import { AppError, notFound } from "../lib/errors";
import { logActivity, type Actor } from "./activity-log";
import { deleteBannerImageFiles, type ImageDeps } from "./images";
import { listPublicCategories, listStorefrontProducts, listStorefrontProductsByIds } from "./storefront-catalog";

// Home page banners and configurable sections (FR-1.1, FR-1.2, FR-A5.2).

export interface HomeMeta {
  ipAddress?: string | null;
}

export type AdminBannerRow = typeof banners.$inferSelect & {
  image: ImageSources | null;
  mobileImage: ImageSources | null;
};

/** A hand-picked product as the admin picker shows it. */
export interface AdminHomePick {
  id: number;
  name: string;
  slug: string;
  status: string;
  /** Price a shopper pays right now (sale applied), and the regular price. */
  price: number;
  compareAtPrice: number | null;
  totalStock: number;
  thumbKey: string | null;
  /** False when a shopper can't see it (draft, archived or deleted). */
  visible: boolean;
}

export type AdminHomeSectionRow = typeof homeSections.$inferSelect & {
  productIds: number[];
  picks: AdminHomePick[];
  /** What the home page shows in this section right now (empty for category tiles). */
  preview: StorefrontProductCard[];
  /** Category tiles the home page shows right now (category_tiles only). */
  categoryPreview: StorefrontCategory[];
};

function decorateBanner(row: typeof banners.$inferSelect): AdminBannerRow {
  return {
    ...row,
    image: row.imageKey ? imageSources(row.imageKey, "banner") : null,
    mobileImage: row.mobileImageKey ? imageSources(row.mobileImageKey, "bannerMobile") : null,
  };
}

// ── Admin Banners (FR-A5.2) ─────────────────────────────────────────────────

export function listBanners(conn: Conn): AdminBannerRow[] {
  return conn
    .select()
    .from(banners)
    .orderBy(asc(banners.sortOrder), asc(banners.id))
    .all()
    .map(decorateBanner);
}

export function getBanner(conn: Conn, id: number): AdminBannerRow {
  const row = conn.select().from(banners).where(eq(banners.id, id)).get();
  if (!row) throw notFound("That banner doesn't exist.");
  return decorateBanner(row);
}

export function createBanner(
  db: DB,
  actor: Actor,
  input: z.output<typeof bannerInputSchema>,
  meta: HomeMeta = {},
): AdminBannerRow {
  return db.transaction((tx) => {
    const now = Date.now();
    const nextOrder =
      input.sortOrder ??
      ((tx.select({ m: max(banners.sortOrder) }).from(banners).get()?.m ?? -1) + 1);
    const created = tx
      .insert(banners)
      .values({
        title: input.title,
        linkUrl: input.linkUrl ?? null,
        sortOrder: nextOrder,
        isActive: input.isActive ?? true,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    logActivity(tx, actor, {
      action: "banner.create",
      entityType: "banner",
      entityId: String(created.id),
      meta: { title: created.title, isActive: created.isActive },
      ipAddress: meta.ipAddress,
    });
    return decorateBanner(created);
  });
}

export function updateBanner(
  db: DB,
  actor: Actor,
  id: number,
  input: z.output<typeof bannerUpdateSchema>,
  meta: HomeMeta = {},
): AdminBannerRow {
  return db.transaction((tx) => {
    const current = tx.select().from(banners).where(eq(banners.id, id)).get();
    if (!current) throw notFound("That banner doesn't exist.");
    const patch: Partial<typeof banners.$inferInsert> = { updatedAt: Date.now() };
    if (input.title !== undefined) patch.title = input.title;
    if (input.linkUrl !== undefined) patch.linkUrl = input.linkUrl;
    if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder;
    if (input.isActive !== undefined) patch.isActive = input.isActive;
    const updated = tx.update(banners).set(patch).where(eq(banners.id, id)).returning().get();
    if (!updated) throw notFound("That banner doesn't exist.");
    logActivity(tx, actor, {
      action: "banner.update",
      entityType: "banner",
      entityId: String(id),
      meta: { title: updated.title, isActive: updated.isActive },
      ipAddress: meta.ipAddress,
    });
    return decorateBanner(updated);
  });
}

export async function deleteBanner(
  db: DB,
  actor: Actor,
  id: number,
  meta: HomeMeta = {},
  deps: ImageDeps = {},
): Promise<void> {
  const row = db.transaction((tx) => {
    const current = tx.select().from(banners).where(eq(banners.id, id)).get();
    if (!current) throw notFound("That banner doesn't exist.");
    tx.delete(banners).where(eq(banners.id, id)).run();
    logActivity(tx, actor, {
      action: "banner.delete",
      entityType: "banner",
      entityId: String(id),
      meta: { title: current.title },
      ipAddress: meta.ipAddress,
    });
    return current;
  });
  await deleteBannerImageFiles(row, deps);
}

export function reorderBanners(db: DB, actor: Actor, ids: number[], meta: HomeMeta = {}): AdminBannerRow[] {
  return db.transaction((tx) => {
    const current = tx.select({ id: banners.id }).from(banners).all();
    const same = current.length === ids.length && new Set(ids).size === ids.length && current.every((c) => ids.includes(c.id));
    if (!same) {
      throw new AppError(422, "BANNER_ORDER_MISMATCH", "The banner list changed. Reload the page and try again.");
    }
    const now = Date.now();
    ids.forEach((bannerId, sortOrder) => {
      tx.update(banners).set({ sortOrder, updatedAt: now }).where(eq(banners.id, bannerId)).run();
    });
    logActivity(tx, actor, {
      action: "banner.reorder",
      entityType: "banner",
      meta: { ids },
      ipAddress: meta.ipAddress,
    });
    return listBanners(tx);
  });
}

// ── Admin Home Sections (FR-A5.2) ───────────────────────────────────────────

function loadPicks(conn: Conn, now: number): Map<number, AdminHomePick[]> {
  const rows = conn
    .select({
      sectionId: homeSectionProducts.sectionId,
      id: products.id,
      name: products.name,
      slug: products.slug,
      status: products.status,
      deletedAt: products.deletedAt,
      price: products.price,
      salePrice: products.salePrice,
      saleStartsAt: products.saleStartsAt,
      saleEndsAt: products.saleEndsAt,
      totalStock: products.totalStock,
      thumbKey: sql<string | null>`(select ${productImages.storageKey} from ${productImages} where ${productImages.productId} = ${products.id} and ${productImages.status} = 'ready' order by ${productImages.sortOrder}, ${productImages.id} limit 1)`,
    })
    .from(homeSectionProducts)
    .innerJoin(products, eq(products.id, homeSectionProducts.productId))
    .orderBy(asc(homeSectionProducts.sortOrder))
    .all();
  const out = new Map<number, AdminHomePick[]>();
  for (const r of rows) {
    const eff = computeEffectivePrice(r, now);
    const list = out.get(r.sectionId) ?? [];
    list.push({
      id: r.id,
      name: r.name,
      slug: r.slug,
      status: r.status,
      price: eff.effectivePrice,
      compareAtPrice: eff.onSale ? eff.listPrice : null,
      totalStock: r.totalStock,
      thumbKey: r.thumbKey,
      visible: r.status === "published" && r.deletedAt === null,
    });
    out.set(r.sectionId, list);
  }
  return out;
}

function sectionProducts(conn: Conn, sec: typeof homeSections.$inferSelect, picks: number[], now: number): StorefrontProductCard[] {
  if (sec.mode === "manual") return listStorefrontProductsByIds(conn, picks, sec.itemLimit, now);
  const query = { sort: "newest" as const, page: 1, limit: sec.itemLimit };
  if (sec.key === "featured") return listStorefrontProducts(conn, { ...query, featured: true }, now).items;
  if (sec.key === "on_sale") return listStorefrontProducts(conn, { ...query, onSale: true }, now).items;
  return listStorefrontProducts(conn, query, now).items;
}

export function listHomeSections(conn: Conn, now = Date.now()): AdminHomeSectionRow[] {
  const picks = loadPicks(conn, now);
  let tiles: StorefrontCategory[] | null = null;
  return conn
    .select()
    .from(homeSections)
    .orderBy(asc(homeSections.sortOrder), asc(homeSections.id))
    .all()
    .map((sec) => {
      const sectionPicks = picks.get(sec.id) ?? [];
      const productIds = sectionPicks.map((p) => p.id);
      return {
        ...sec,
        productIds,
        picks: sectionPicks,
        preview: isProductSection(sec.key) ? sectionProducts(conn, sec, productIds, now) : [],
        categoryPreview:
          sec.key === "category_tiles" ? categoryTiles((tiles ??= listPublicCategories(conn)), sec.itemLimit) : [],
      };
    });
}

export function updateHomeSections(
  db: DB,
  actor: Actor,
  input: z.output<typeof homeSectionsUpdateSchema>,
  meta: HomeMeta = {},
): AdminHomeSectionRow[] {
  return db.transaction((tx) => {
    const idByKey = new Map(tx.select({ id: homeSections.id, key: homeSections.key }).from(homeSections).all().map((r) => [r.key, r.id]));
    for (const item of input.sections) {
      if (!idByKey.has(item.key)) {
        throw notFound(`Home section "${item.key}" doesn't exist.`);
      }
    }
    // Hand-picked products must exist (deleted ones can't be picked).
    const pickedIds = [...new Set(input.sections.flatMap((s) => s.productIds))];
    if (pickedIds.length > 0) {
      const found = new Set(
        tx.select({ id: products.id }).from(products).where(and(inArray(products.id, pickedIds), isNull(products.deletedAt))).all().map((r) => r.id),
      );
      const fields: Record<string, string[]> = {};
      input.sections.forEach((s, i) => {
        if (s.productIds.some((id) => !found.has(id))) {
          fields[`sections.${i}.productIds`] = ["One of the picked products no longer exists. Remove it and save again."];
        }
      });
      if (Object.keys(fields).length > 0) {
        throw new AppError(422, "VALIDATION_ERROR", "Some picked products no longer exist.", fields);
      }
    }
    const now = Date.now();
    for (const item of input.sections) {
      const sectionId = idByKey.get(item.key)!;
      tx.update(homeSections)
        .set({
          title: item.title,
          isActive: item.isActive,
          sortOrder: item.sortOrder,
          itemLimit: item.itemLimit,
          mode: item.mode,
          updatedAt: now,
        })
        .where(eq(homeSections.id, sectionId))
        .run();
      // Picks are kept even in "auto" mode so switching back restores them.
      tx.delete(homeSectionProducts).where(eq(homeSectionProducts.sectionId, sectionId)).run();
      if (item.productIds.length > 0) {
        tx.insert(homeSectionProducts)
          .values(item.productIds.map((productId, sortOrder) => ({ sectionId, productId, sortOrder })))
          .run();
      }
    }
    logActivity(tx, actor, {
      action: "home_sections.update",
      entityType: "home_section",
      meta: {
        sections: input.sections.map((s) => ({
          key: s.key,
          isActive: s.isActive,
          sortOrder: s.sortOrder,
          itemLimit: s.itemLimit,
          mode: s.mode,
          productIds: s.productIds,
        })),
      },
      ipAddress: meta.ipAddress,
    });
    return listHomeSections(tx);
  });
}

// ── Public Home Page (FR-1.1, FR-1.2) ───────────────────────────────────────

// Top-level categories first; spare tiles go to sub-categories that have a photo.
function categoryTiles(roots: StorefrontCategory[], limit: number): StorefrontCategory[] {
  const withPhoto = roots.flatMap((root) => root.children ?? []).filter((child) => child.image);
  return [...roots, ...withPhoto].slice(0, limit);
}

export function getStorefrontHome(conn: Conn, now = Date.now()): StorefrontHomeData {
  const activeBanners: StorefrontBanner[] = conn
    .select()
    .from(banners)
    // A banner without its desktop photo (not uploaded yet, or still processing) isn't shown.
    .where(and(eq(banners.isActive, true), isNotNull(banners.imageKey)))
    .orderBy(asc(banners.sortOrder), asc(banners.id))
    .all()
    .map((b) => ({
      id: b.id,
      title: b.title,
      linkUrl: b.linkUrl,
      sortOrder: b.sortOrder,
      image: b.imageKey ? imageSources(b.imageKey, "banner") : null,
      mobileImage: b.mobileImageKey ? imageSources(b.mobileImageKey, "bannerMobile") : null,
    }));

  const activeSections = conn
    .select()
    .from(homeSections)
    .where(eq(homeSections.isActive, true))
    .orderBy(asc(homeSections.sortOrder), asc(homeSections.id))
    .all();

  const pickIds = new Map<number, number[]>();
  for (const r of conn
    .select({ sectionId: homeSectionProducts.sectionId, productId: homeSectionProducts.productId })
    .from(homeSectionProducts)
    .orderBy(asc(homeSectionProducts.sortOrder))
    .all()) {
    pickIds.set(r.sectionId, [...(pickIds.get(r.sectionId) ?? []), r.productId]);
  }

  const sections: StorefrontHomeSection[] = activeSections.map((sec) => {
    if (sec.key === "category_tiles") {
      return {
        key: "category_tiles",
        title: sec.title,
        sortOrder: sec.sortOrder,
        itemLimit: sec.itemLimit,
        categories: categoryTiles(listPublicCategories(conn), sec.itemLimit),
      };
    }
    return {
      key: sec.key,
      title: sec.title,
      sortOrder: sec.sortOrder,
      itemLimit: sec.itemLimit,
      products: sectionProducts(conn, sec, pickIds.get(sec.id) ?? [], now),
    };
  });

  return { banners: activeBanners, sections };
}

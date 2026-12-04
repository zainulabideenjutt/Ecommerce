import { and, asc, eq, isNotNull, max } from "drizzle-orm";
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
} from "@/shared/storefront";
import type { Conn, DB } from "../db/client";
import { banners, homeSections } from "../db/schema";
import { AppError, notFound } from "../lib/errors";
import { logActivity, type Actor } from "./activity-log";
import { deleteBannerImageFiles, type ImageDeps } from "./images";
import { listPublicCategories, listStorefrontProducts } from "./storefront-catalog";

// Home page banners and configurable sections (FR-1.1, FR-1.2, FR-A5.2).

export interface HomeMeta {
  ipAddress?: string | null;
}

export type AdminBannerRow = typeof banners.$inferSelect & {
  image: ImageSources | null;
  mobileImage: ImageSources | null;
};

export type AdminHomeSectionRow = typeof homeSections.$inferSelect;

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

export function listHomeSections(conn: Conn): AdminHomeSectionRow[] {
  return conn
    .select()
    .from(homeSections)
    .orderBy(asc(homeSections.sortOrder), asc(homeSections.id))
    .all();
}

export function updateHomeSections(
  db: DB,
  actor: Actor,
  input: z.output<typeof homeSectionsUpdateSchema>,
  meta: HomeMeta = {},
): AdminHomeSectionRow[] {
  return db.transaction((tx) => {
    const existing = new Set(tx.select({ key: homeSections.key }).from(homeSections).all().map((r) => r.key));
    for (const item of input.sections) {
      if (!existing.has(item.key)) {
        throw notFound(`Home section "${item.key}" doesn't exist.`);
      }
    }
    const now = Date.now();
    for (const item of input.sections) {
      tx.update(homeSections)
        .set({
          title: item.title,
          isActive: item.isActive,
          sortOrder: item.sortOrder,
          itemLimit: item.itemLimit,
          updatedAt: now,
        })
        .where(eq(homeSections.key, item.key))
        .run();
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
    const products =
      sec.key === "featured"
        ? listStorefrontProducts(conn, { featured: true, sort: "newest", page: 1, limit: sec.itemLimit }, now).items
        : sec.key === "on_sale"
          ? listStorefrontProducts(conn, { onSale: true, sort: "newest", page: 1, limit: sec.itemLimit }, now).items
          : listStorefrontProducts(conn, { sort: "newest", page: 1, limit: sec.itemLimit }, now).items;
    return {
      key: sec.key,
      title: sec.title,
      sortOrder: sec.sortOrder,
      itemLimit: sec.itemLimit,
      products,
    };
  });

  return { banners: activeBanners, sections };
}

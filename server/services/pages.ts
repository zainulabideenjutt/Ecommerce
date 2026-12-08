import { and, asc, desc, eq } from "drizzle-orm";
import type { z } from "zod";
import { t } from "@/i18n";
import type { PageDetail, pageInputSchema, PageRow, PublicPage } from "@/shared/content";
import { slugify } from "@/shared/slug";
import type { Conn, DB } from "../db/client";
import { pages } from "../db/schema";
import { conflict, notFound } from "../lib/errors";
import { sanitizeRichText } from "../lib/sanitize";
import { logActivity, type Actor } from "./activity-log";
import { resolveSlug } from "./slugs";

// Static pages (FR-11.1, FR-A6.1). System pages (About, Shipping, Returns, Privacy, Terms) keep
// their slug and can't be deleted (NFR-12). Body HTML is sanitized on save and again on output (NFR-7).

type PageInput = z.output<typeof pageInputSchema>;
interface Meta {
  ipAddress?: string | null;
}
type Page = typeof pages.$inferSelect;

const toRow = (p: Page): PageRow => ({
  id: p.id,
  slug: p.slug,
  title: p.title,
  isSystem: p.isSystem,
  isPublished: p.isPublished,
  updatedAt: p.updatedAt,
});

const toDetail = (p: Page): PageDetail => ({
  ...toRow(p),
  bodyHtml: p.bodyHtml,
  metaTitle: p.metaTitle,
  metaDescription: p.metaDescription,
  createdAt: p.createdAt,
});

const pageNotFound = () => notFound(t("content.server.pageNotFound"));
const blankToNull = (v: string | null | undefined) => (v ? v : null);

export function listPages(conn: Conn): PageRow[] {
  return conn.select().from(pages).orderBy(desc(pages.isSystem), asc(pages.title)).all().map(toRow);
}

export function findPage(conn: Conn, id: number): PageDetail | null {
  const row = conn.select().from(pages).where(eq(pages.id, id)).get();
  return row ? toDetail(row) : null;
}

export function getPage(conn: Conn, id: number): PageDetail {
  const page = findPage(conn, id);
  if (!page) throw pageNotFound();
  return page;
}

/** Published page by slug, or null. */
export function findPublicPage(conn: Conn, slug: string): PublicPage | null {
  const p = conn
    .select()
    .from(pages)
    .where(and(eq(pages.slug, slug), eq(pages.isPublished, true)))
    .get();
  if (!p) return null;
  return {
    slug: p.slug,
    title: p.title,
    bodyHtml: sanitizeRichText(p.bodyHtml),
    metaTitle: p.metaTitle,
    metaDescription: p.metaDescription,
    updatedAt: p.updatedAt,
  };
}

export function getPublicPage(conn: Conn, slug: string): PublicPage {
  const page = findPublicPage(conn, slug);
  if (!page) throw pageNotFound();
  return page;
}

function pageSlug(conn: Conn, input: PageInput, excludeId?: number): string {
  const explicit = input.slug ? slugify(input.slug) : undefined;
  return resolveSlug(conn, pages, { explicit: explicit || undefined, name: input.title, excludeId, fallback: "page" });
}

export function createPage(db: DB, actor: Actor, input: PageInput, meta: Meta = {}): PageDetail {
  return db.transaction((tx) => {
    const now = Date.now();
    const row = tx
      .insert(pages)
      .values({
        slug: pageSlug(tx, input),
        title: input.title,
        bodyHtml: sanitizeRichText(input.bodyHtml),
        metaTitle: blankToNull(input.metaTitle),
        metaDescription: blankToNull(input.metaDescription),
        isPublished: input.isPublished,
        isSystem: false,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    logActivity(tx, actor, {
      action: "page.create",
      entityType: "page",
      entityId: String(row.id),
      meta: { title: row.title, slug: row.slug },
      ipAddress: meta.ipAddress,
    });
    return toDetail(row);
  });
}

export function updatePage(db: DB, actor: Actor, id: number, input: PageInput, meta: Meta = {}): PageDetail {
  return db.transaction((tx) => {
    const current = tx.select().from(pages).where(eq(pages.id, id)).get();
    if (!current) throw pageNotFound();
    // System pages keep their slug; others keep it unless a new one is typed.
    const slug = current.isSystem || !input.slug ? current.slug : pageSlug(tx, input, id);
    const row = tx
      .update(pages)
      .set({
        slug,
        title: input.title,
        bodyHtml: sanitizeRichText(input.bodyHtml),
        metaTitle: blankToNull(input.metaTitle),
        metaDescription: blankToNull(input.metaDescription),
        isPublished: input.isPublished,
        updatedAt: Date.now(),
      })
      .where(eq(pages.id, id))
      .returning()
      .get()!;
    logActivity(tx, actor, {
      action: "page.update",
      entityType: "page",
      entityId: String(id),
      meta: { title: row.title, slug: row.slug },
      ipAddress: meta.ipAddress,
    });
    return toDetail(row);
  });
}

export function deletePage(db: DB, actor: Actor, id: number, meta: Meta = {}): void {
  db.transaction((tx) => {
    const current = tx.select().from(pages).where(eq(pages.id, id)).get();
    if (!current) throw pageNotFound();
    if (current.isSystem) throw conflict("SYSTEM_PAGE", t("content.server.systemPage"));
    tx.delete(pages).where(eq(pages.id, id)).run();
    logActivity(tx, actor, {
      action: "page.delete",
      entityType: "page",
      entityId: String(id),
      meta: { title: current.title, slug: current.slug },
      ipAddress: meta.ipAddress,
    });
  });
}

/** What a draft body would look like once saved; nothing is written (NFR-7). */
export function previewPageBody(bodyHtml: string): { html: string } {
  return { html: sanitizeRichText(bodyHtml) };
}

import { and, asc, eq, isNull } from "drizzle-orm";
import type { Metadata } from "next";
import { imageSources } from "@/shared/images";
import { paisaToRupees } from "@/shared/money";
import type { StorefrontProductDetail } from "@/shared/storefront";
import type { Conn } from "../db/client";
import { pages, products } from "../db/schema";
import { env } from "../lib/env";
import { getSettings } from "./settings";
import { loadActiveCategories } from "./storefront-catalog";

// NFR-10: absolute URLs, Open Graph tags, sitemap.xml and robots.txt.

/** The public site address (APP_URL) without a trailing slash. */
export function siteUrl(): string {
  return env().appUrl.replace(/\/+$/, "");
}

export function absoluteUrl(path: string): string {
  return new URL(path, `${siteUrl()}/`).toString();
}

/** The biggest picture in a srcset ("a.webp 320w, b.webp 1024w" → b.webp), for share previews. */
export function largestImage(image: { src: string; srcSet?: string } | null | undefined): string | null {
  if (!image) return null;
  const last = image.srcSet?.split(",").at(-1)?.trim().split(/\s+/)[0];
  return last || image.src || null;
}

/** Plain-text start of rich text, for meta descriptions (about 160 characters, cut at a word). */
export function plainExcerpt(html: string, max = 160): string {
  const text = html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 30)).trimEnd()}…`;
}

export interface ShareInput {
  title: string;
  description?: string | null;
  /** Site path, e.g. /tracksuits/zip-up-navy. Used for og:url and the canonical link. */
  path: string;
  image?: string | null;
  imageAlt?: string | null;
}

/**
 * Canonical + Open Graph + Twitter card for one page. Next.js replaces (not merges) a parent's
 * openGraph, so every page builds the full set here, including the store name and fallback logo.
 */
export function shareMetadata(conn: Conn, input: ShareInput): Pick<Metadata, "alternates" | "openGraph" | "twitter"> {
  const s = getSettings(conn, ["store.name", "store.tagline", "store.logo_key"]);
  const image =
    input.image ??
    (s["store.logo_key"] ? largestImage(imageSources(s["store.logo_key"], "logo")) : "/opengraph-image.png");
  const description = input.description || s["store.tagline"] || undefined;
  const images = image ? [{ url: image, alt: input.imageAlt || input.title }] : undefined;
  return {
    alternates: { canonical: input.path },
    openGraph: {
      type: "website",
      siteName: s["store.name"],
      locale: "en_PK",
      url: input.path,
      title: input.title,
      description,
      images,
    },
    twitter: { card: image ? "summary_large_image" : "summary", title: input.title, description, images: images?.map((i) => i.url) },
  };
}

/** Safely serializes JSON-LD so `</script>` cannot break out of a script tag. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function breadcrumbJsonLd(items: ReadonlyArray<{ name: string; path?: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      ...(item.path ? { item: absoluteUrl(item.path) } : {}),
    })),
  };
}

export function productJsonLd(product: StorefrontProductDetail, storeName: string) {
  const url = absoluteUrl(`/${product.category.slug}/${product.slug}`);
  const images = product.images
    .map((img) => largestImage(img))
    .filter((u): u is string => Boolean(u))
    .map((u) => absoluteUrl(u));
  const firstSku = product.variants[0]?.sku;
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    url,
    description: product.metaDescription || plainExcerpt(product.descriptionHtml) || product.name,
    ...(images.length > 0 ? { image: images } : {}),
    ...(firstSku ? { sku: firstSku } : {}),
    brand: {
      "@type": "Brand",
      name: product.brand?.name || storeName,
    },
    offers: {
      "@type": "Offer",
      url,
      priceCurrency: "PKR",
      price: paisaToRupees(product.effectivePrice).toFixed(2),
      availability: product.inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      itemCondition: "https://schema.org/NewCondition",
      seller: {
        "@type": "Organization",
        name: storeName,
      },
    },
    ...(product.ratingCount > 0
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: Number(product.ratingAvg.toFixed(1)),
            reviewCount: product.ratingCount,
          },
        }
      : {}),
  };
}

export function faqJsonLd(faqs: ReadonlyArray<{ question: string; answer: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: f.answer,
      },
    })),
  };
}

export interface SitemapUrl {
  url: string;
  lastModified?: Date;
  changeFrequency?: "daily" | "weekly" | "monthly";
  priority?: number;
}

/** Every public page a search engine should know about: published products in visible categories only. */
export function listSitemapUrls(conn: Conn): SitemapUrl[] {
  const cats = loadActiveCategories(conn);
  const urls: SitemapUrl[] = [
    { url: absoluteUrl("/"), changeFrequency: "daily", priority: 1 },
    { url: absoluteUrl("/shop"), changeFrequency: "daily", priority: 0.8 },
  ];

  for (const c of cats.all) {
    urls.push({ url: absoluteUrl(`/${c.slug}`), changeFrequency: "daily", priority: c.parentId === null ? 0.8 : 0.7 });
  }

  const productRows = conn
    .select({ slug: products.slug, categoryId: products.categoryId, updatedAt: products.updatedAt })
    .from(products)
    .where(and(eq(products.status, "published"), isNull(products.deletedAt)))
    .orderBy(asc(products.id))
    .all();
  for (const p of productRows) {
    const cat = cats.byId.get(p.categoryId);
    if (!cat) continue; // hidden category → product page is not public either
    urls.push({ url: absoluteUrl(`/${cat.slug}/${p.slug}`), lastModified: new Date(p.updatedAt), changeFrequency: "weekly", priority: 0.9 });
  }

  const pageRows = conn
    .select({ slug: pages.slug, updatedAt: pages.updatedAt })
    .from(pages)
    .where(eq(pages.isPublished, true))
    .orderBy(asc(pages.slug))
    .all();
  for (const p of pageRows) {
    urls.push({ url: absoluteUrl(`/pages/${p.slug}`), lastModified: new Date(p.updatedAt), changeFrequency: "monthly", priority: 0.4 });
  }

  urls.push(
    { url: absoluteUrl("/faqs"), changeFrequency: "monthly", priority: 0.4 },
    { url: absoluteUrl("/contact"), changeFrequency: "monthly", priority: 0.4 },
  );
  return urls;
}

/** Private or per-shopper areas kept out of search results. */
export const ROBOTS_DISALLOW = ["/admin", "/api/", "/cart", "/checkout", "/account", "/orders", "/order-received", "/search"];

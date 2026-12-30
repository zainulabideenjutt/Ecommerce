import type { Metadata } from "next";
import Link from "next/link";
import { parseStorefrontSearchQuery, toSearchListingParams } from "@/components/store/catalog/catalog-url";
import { SearchResults } from "@/components/store/catalog/search-results";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { t } from "@/i18n";
import { getDb } from "@/server/db/client";
import { getSearchFacets, searchStorefrontProducts } from "@/server/services/search";
import { getSettings } from "@/server/services/settings";
import type { StorefrontFacets } from "@/shared/storefront";

export const dynamic = "force-dynamic";

type SearchPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const EMPTY_FACETS: StorefrontFacets = {
  categories: [],
  brands: [],
  sizes: [],
  colors: [],
  priceRange: { min: 0, max: 0 },
  inStockCount: 0,
};

export async function generateMetadata({ searchParams }: SearchPageProps): Promise<Metadata> {
  const rawSearchParams = await searchParams;
  const query = parseStorefrontSearchQuery(rawSearchParams);
  if (query.q) {
    const fallbackTagline = getSettings(getDb(), ["store.tagline"])["store.tagline"] || t("store.tagline");
    return {
      title: t("search.resultsTitle", { query: query.q }),
      description: fallbackTagline,
      // Result pages are endless variations of the catalog: keep them out of the index (NFR-10).
      robots: { index: false, follow: true },
    };
  }
  return {
    title: t("search.title"),
    description: t("search.empty.promptBody"),
    robots: { index: false, follow: true },
  };
}

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const rawSearchParams = await searchParams;
  const query = parseStorefrontSearchQuery(rawSearchParams);
  const db = getDb();

  const initialResult = searchStorefrontProducts(db, query);
  const initialFacets = query.q
    ? getSearchFacets(db, {
        q: query.q,
        category: query.category,
        brand: query.brand,
        size: query.size,
        color: query.color,
        min: query.min ?? query.minPrice,
        max: query.max ?? query.maxPrice,
        inStock: query.inStock,
        onSale: query.onSale,
      })
    : EMPTY_FACETS;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:py-8">
      <Breadcrumb aria-label={t("catalog.breadcrumbLabel")}>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link href="/">{t("nav.home")}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{t("search.title")}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <header className="flex flex-col gap-1.5">
        <h1 className="font-heading text-2xl font-semibold tracking-tight wrap-anywhere text-foreground sm:text-3xl">
          {query.q ? t("search.resultsTitle", { query: query.q }) : t("search.title")}
        </h1>
      </header>

      <SearchResults
        initialResult={initialResult}
        initialFacets={initialFacets}
        initialParams={toSearchListingParams(query)}
      />
    </div>
  );
}

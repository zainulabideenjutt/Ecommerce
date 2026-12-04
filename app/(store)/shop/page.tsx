import type { Metadata } from "next";
import Link from "next/link";
import { CategoryListing } from "@/components/store/catalog/category-listing";
import { parseStorefrontProductQuery } from "@/components/store/catalog/catalog-url";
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
import {
  getStorefrontFacets,
  listPublicCategories,
  listStorefrontProducts,
} from "@/server/services/storefront-catalog";

export const dynamic = "force-dynamic";

type ShopPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export const metadata: Metadata = {
  title: t("catalog.shop.title"),
  description: t("catalog.shop.metaDescription"),
};

export default async function ShopPage({ searchParams }: ShopPageProps) {
  const rawSearchParams = await searchParams;
  const db = getDb();

  const query = parseStorefrontProductQuery(rawSearchParams);

  const categories = listPublicCategories(db);
  const initialList = listStorefrontProducts(db, query);
  const initialFacets = getStorefrontFacets(db, {
    category: query.category,
    brand: query.brand,
    size: query.size,
    color: query.color,
    min: query.min ?? query.minPrice,
    max: query.max ?? query.maxPrice,
    inStock: query.inStock,
    onSale: query.onSale,
    featured: query.featured,
  });

  const headingTitle = query.onSale
    ? t("catalog.activeFilter.onSale")
    : t("catalog.shop.title");

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-4 sm:px-6 lg:px-12 lg:py-6">
      <Breadcrumb aria-label={t("catalog.breadcrumbLabel")}>
        <BreadcrumbList className="text-xs">
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link href="/">{t("nav.home")}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator>/</BreadcrumbSeparator>
          <BreadcrumbItem>
            <BreadcrumbPage>{t("catalog.title")}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <CategoryListing
        title={headingTitle}
        description={t("catalog.shop.subtitle")}
        category={null}
        categoryTree={categories}
        initialList={initialList}
        initialFacets={initialFacets}
        initialParams={{
          category: query.category,
          brand: query.brand ?? [],
          size: query.size ?? [],
          color: query.color ?? [],
          min: query.min ?? query.minPrice,
          max: query.max ?? query.maxPrice,
          inStock: Boolean(query.inStock),
          onSale: Boolean(query.onSale),
          featured: Boolean(query.featured),
          sort: query.sort,
        }}
      />
    </div>
  );
}

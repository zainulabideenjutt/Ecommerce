import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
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
  getPublicCategoryBySlug,
  getStorefrontFacets,
  listPublicCategories,
  listStorefrontProducts,
} from "@/server/services/storefront-catalog";

export const dynamic = "force-dynamic";

type CategoryPageProps = {
  params: Promise<{ category: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ category: string }>;
}): Promise<Metadata> {
  const { category: categorySlug } = await params;
  const category = getPublicCategoryBySlug(getDb(), categorySlug);
  if (!category) notFound();
  return {
    title: category.metaTitle || category.name,
    description: category.metaDescription || t("store.tagline"),
  };
}

export default async function CategoryPage({ params, searchParams }: CategoryPageProps) {
  const [{ category: categorySlug }, rawSearchParams] = await Promise.all([params, searchParams]);
  const db = getDb();

  const category = getPublicCategoryBySlug(db, categorySlug);
  if (!category) notFound();

  const query = parseStorefrontProductQuery(rawSearchParams, category.slug);

  const categories = listPublicCategories(db);
  const initialList = listStorefrontProducts(db, query);
  const initialFacets = getStorefrontFacets(db, {
    category: category.slug,
    brand: query.brand,
    size: query.size,
    color: query.color,
    min: query.min ?? query.minPrice,
    max: query.max ?? query.maxPrice,
    inStock: query.inStock,
    onSale: query.onSale,
    featured: query.featured,
  });

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-4 sm:px-6 lg:px-12 lg:py-6">
      <Breadcrumb aria-label={t("catalog.breadcrumbLabel")}>
        <BreadcrumbList className="text-xs">
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link href="/">{t("nav.home")}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          {category.parent ? (
            <>
              <BreadcrumbSeparator>/</BreadcrumbSeparator>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link href={`/${category.parent.slug}`}>{category.parent.name}</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
            </>
          ) : null}
          <BreadcrumbSeparator>/</BreadcrumbSeparator>
          <BreadcrumbItem>
            <BreadcrumbPage>{category.name}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <CategoryListing
        title={category.name}
        description={category.metaDescription}
        category={category}
        categoryTree={categories}
        initialList={initialList}
        initialFacets={initialFacets}
        initialParams={{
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

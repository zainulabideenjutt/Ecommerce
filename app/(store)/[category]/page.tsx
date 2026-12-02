import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CategoryListing } from "@/components/store/catalog/category-listing";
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
  listStorefrontProducts,
} from "@/server/services/storefront-catalog";
import { storefrontProductQuerySchema, type StorefrontProductQuery } from "@/shared/storefront";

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

  const parsed = storefrontProductQuerySchema.safeParse({
    ...rawSearchParams,
    category: category.slug,
  });

  const query: StorefrontProductQuery = parsed.success
    ? parsed.data
    : {
        category: category.slug,
        sort: "newest",
        page: 1,
        limit: 12,
      };

  const initialList = listStorefrontProducts(db, query);
  const initialFacets = getStorefrontFacets(db, {
    category: category.slug,
    brand: query.brand,
    size: query.size,
    color: query.color,
    min: query.min,
    max: query.max,
    inStock: query.inStock,
    onSale: query.onSale,
    featured: query.featured,
  });

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:py-8">
      <Breadcrumb aria-label={t("catalog.breadcrumbLabel")}>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link href="/">{t("nav.home")}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          {category.parent ? (
            <>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link href={`/${category.parent.slug}`}>{category.parent.name}</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
            </>
          ) : null}
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{category.name}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <header className="flex flex-col gap-1.5">
        <h1 className="font-heading text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          {category.name}
        </h1>
        {category.metaDescription ? (
          <p className="max-w-2xl text-sm text-muted-foreground">{category.metaDescription}</p>
        ) : null}
      </header>

      <CategoryListing
        category={category}
        initialList={initialList}
        initialFacets={initialFacets}
        initialParams={{
          brand: query.brand ?? [],
          size: query.size ?? [],
          color: query.color ?? [],
          min: query.min,
          max: query.max,
          inStock: Boolean(query.inStock),
          sort: query.sort,
        }}
      />
    </div>
  );
}

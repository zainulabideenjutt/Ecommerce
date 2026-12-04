import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ProductDetail } from "@/components/store/catalog/product-detail";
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
import { findPublicPage } from "@/server/services/pages";
import { getRelatedProducts, getStorefrontProductDetail } from "@/server/services/storefront-catalog";

export const dynamic = "force-dynamic";

type ProductPageProps = {
  params: Promise<{ category: string; product: string }>;
};

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const { product: productSlug } = await params;
  const product = getStorefrontProductDetail(getDb(), productSlug);
  if (!product) notFound();
  return {
    title: product.metaTitle || product.name,
    description: product.metaDescription || t("store.tagline"),
  };
}

export default async function ProductPage({ params }: ProductPageProps) {
  const { category: categorySlug, product: productSlug } = await params;
  const db = getDb();

  const product = getStorefrontProductDetail(db, productSlug);
  if (!product) notFound();

  const normalizedCategory = categorySlug.toLowerCase();
  if (
    normalizedCategory !== product.category.slug &&
    normalizedCategory !== product.category.parent?.slug
  ) {
    redirect(`/${product.category.slug}/${product.slug}`);
  }

  const related = getRelatedProducts(db, product.slug, 4);
  // Show "Size guide" only when the store has published a size page (spec v2).
  const sizeGuideSlug = ["size-chart", "size-guide"].find((slug) => findPublicPage(db, slug));
  const sizeGuideHref = sizeGuideSlug ? `/pages/${sizeGuideSlug}` : null;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 sm:px-6 sm:pt-4 lg:px-12 lg:py-6">
      <Breadcrumb aria-label={t("catalog.breadcrumbLabel")} className="hidden sm:block">
        <BreadcrumbList className="text-xs">
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link href="/">{t("nav.home")}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          {product.category.parent ? (
            <>
              <BreadcrumbSeparator>/</BreadcrumbSeparator>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link href={`/${product.category.parent.slug}`}>
                    {product.category.parent.name}
                  </Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
            </>
          ) : null}
          <BreadcrumbSeparator>/</BreadcrumbSeparator>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link href={`/${product.category.slug}`}>{product.category.name}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator>/</BreadcrumbSeparator>
          <BreadcrumbItem>
            <BreadcrumbPage>{product.name}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <ProductDetail product={product} related={related} sizeGuideHref={sizeGuideHref} />
    </div>
  );
}

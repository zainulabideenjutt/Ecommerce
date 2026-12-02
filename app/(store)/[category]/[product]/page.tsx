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

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:py-8">
      <Breadcrumb aria-label={t("catalog.breadcrumbLabel")}>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link href="/">{t("nav.home")}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          {product.category.parent ? (
            <>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link href={`/${product.category.parent.slug}`}>
                    {product.category.parent.name}
                  </Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
            </>
          ) : null}
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link href={`/${product.category.slug}`}>{product.category.name}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{product.name}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <ProductDetail product={product} related={related} />
    </div>
  );
}

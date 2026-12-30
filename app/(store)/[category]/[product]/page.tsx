import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ProductDetail } from "@/components/store/catalog/product-detail";
import { ProductReviews } from "@/components/store/reviews/product-reviews";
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
import { listProductReviews } from "@/server/services/reviews";
import { getSettings } from "@/server/services/settings";
import { largestImage, plainExcerpt, productJsonLd, breadcrumbJsonLd, serializeJsonLd, shareMetadata } from "@/server/services/seo";
import { getRelatedProducts, getStorefrontProductDetail } from "@/server/services/storefront-catalog";
import { getPublicStoreConfig } from "@/server/services/store-config";
import { paisaToRupees } from "@/shared/money";

export const dynamic = "force-dynamic";

type ProductPageProps = {
  params: Promise<{ category: string; product: string }>;
};

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const { product: productSlug } = await params;
  const db = getDb();
  const product = getStorefrontProductDetail(db, productSlug);
  if (!product) notFound();
  const title = product.metaTitle || product.name;
  const fallbackTagline = getSettings(db, ["store.tagline"])["store.tagline"] || t("store.tagline");
  const description = product.metaDescription || plainExcerpt(product.descriptionHtml) || fallbackTagline;
  const cover = product.images[0];
  return {
    title,
    description,
    // Canonical is the product's own category, whichever category URL was opened (NFR-10).
    ...shareMetadata(db, {
      title,
      description,
      path: `/${product.category.slug}/${product.slug}`,
      image: largestImage(cover),
      imageAlt: cover?.alt ?? product.name,
    }),
    // Facebook / WhatsApp product price tags.
    other: {
      "product:price:amount": paisaToRupees(product.effectivePrice).toFixed(2),
      "product:price:currency": "PKR",
      "product:availability": product.inStock ? "in stock" : "out of stock",
    },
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
  const config = getPublicStoreConfig(db);
  const crumbsLd = breadcrumbJsonLd([
    { name: t("nav.home"), path: "/" },
    ...(product.category.parent ? [{ name: product.category.parent.name, path: `/${product.category.parent.slug}` }] : []),
    { name: product.category.name, path: `/${product.category.slug}` },
    { name: product.name },
  ]);
  const prodLd = productJsonLd(product, config.store.name);

  return (
    // data-product-page switches the phone header to its product form (site-header.tsx). It sits at the
    // start of the page so the header is right from the first paint and nothing jumps.
    <div data-product-page="" className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 sm:px-6 sm:pt-4 lg:px-12 lg:py-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd([prodLd, crumbsLd]) }} />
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

      <ProductDetail
        product={product}
        related={related}
        whatsappUrl={config.store.whatsappUrl}
        whatsappProductMessage={config.store.whatsappProductMessage}
        reviews={<ProductReviews productId={product.id} slug={product.slug} initial={listProductReviews(db, product.id)} />}
      />
    </div>
  );
}

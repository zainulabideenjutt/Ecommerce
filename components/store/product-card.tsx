import Link from "next/link";
import Package from "lucide-react/icons/package";
import Star from "lucide-react/icons/star";
import { ProductCardActions } from "@/components/store/product-card-actions";
import {
  getProductCardDefaultVariantId,
  resolveProductCardBadge,
} from "@/components/store/product-card-helpers";
import { ProductCardQuickAdd } from "@/components/store/product-card-quick-add";
import { ProductCardSwatches } from "@/components/store/product-card-swatches";
import { Badge } from "@/components/ui/badge";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { formatPKR } from "@/shared/money";
import type { StorefrontProductCard } from "@/shared/storefront";

export interface ProductCardProps {
  product: StorefrontProductCard;
  priority?: boolean;
  className?: string;
  whatsappUrl?: string | null;
  whatsappProductMessage?: string;
}

const IMAGE_SIZES = "(min-width: 1024px) 24vw, (min-width: 640px) 31vw, 47vw";

// Spec v2 product card: the whole card is one link; Wishlist, Quick View, Quick Add,
// and interactive colour swatches are siblings of the link (never nested inside it).
export function ProductCard({
  product,
  priority = false,
  className,
  whatsappUrl = null,
  whatsappProductMessage,
}: ProductCardProps) {
  const href = `/${product.category.slug}/${product.slug}`;
  const alt = product.image?.alt?.trim() || product.name;
  const badge = resolveProductCardBadge(product);
  const defaultVariantId = getProductCardDefaultVariantId(product);

  return (
    <article className={cn("group/card product-card-hover-group relative flex h-full flex-col", className)}>
      <Link
        href={href}
        prefetch={false}
        className="flex flex-1 flex-col rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-surface-mid">
          {product.image ? (
            <img
              src={product.image.src}
              srcSet={product.image.srcSet}
              sizes={IMAGE_SIZES}
              alt={alt}
              width={640}
              height={640}
              loading={priority ? "eager" : "lazy"}
              fetchPriority={priority ? "high" : "low"}
              decoding="async"
              className={cn(
                "h-full w-full object-cover",
                !product.hoverImage &&
                  "product-card-hover-scale transition-transform duration-300 ease-out group-hover/card:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover/card:scale-100",
                !product.inStock && "opacity-75",
              )}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-muted-foreground/60">
              <Package aria-hidden className="size-10 stroke-[1.5]" />
            </div>
          )}

          {product.image && product.hoverImage ? (
            // Image rollover on desktop devices with hover support; hidden + lazy so mobile never downloads a second image.
            <img
              src={product.hoverImage.src}
              srcSet={product.hoverImage.srcSet}
              sizes={IMAGE_SIZES}
              alt=""
              aria-hidden
              width={640}
              height={640}
              loading="lazy"
              decoding="async"
              className="product-card-hover-img absolute inset-0 hidden h-full w-full object-cover opacity-0 transition-opacity duration-300 group-hover/card:opacity-100 lg:block motion-reduce:transition-none"
            />
          ) : null}

          {badge?.kind === "out_of_stock" ? (
            <CardBadge variant="secondary">{t("catalog.badge.outOfStock")}</CardBadge>
          ) : badge?.kind === "sale" ? (
            <CardBadge variant="sale">{t("card.badge.sale", { percent: badge.discountPercent })}</CardBadge>
          ) : badge?.kind === "new" ? (
            <CardBadge variant="default" className="bg-brand text-brand-foreground">{t("card.badge.new")}</CardBadge>
          ) : null}
        </div>

        <div className="flex flex-1 flex-col pt-3">
          {product.brand ? (
            <p className="truncate text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
              {product.brand.name}
            </p>
          ) : null}

          <h3 className="product-card-hover-underline mt-1 line-clamp-2 text-sm leading-snug font-medium text-foreground underline-offset-4 group-hover/card:underline lg:line-clamp-1 lg:font-semibold">
            {product.name}
          </h3>

          {product.ratingCount > 0 ? (
            <p className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
              <Star aria-hidden className="size-3.5 shrink-0 fill-current text-highlight" />
              <span className="sr-only">{t("reviews.cardSr", { rating: product.ratingAvg.toFixed(1), count: product.ratingCount })}</span>
              <span aria-hidden>
                {product.ratingAvg.toFixed(1)} ({product.ratingCount})
              </span>
            </p>
          ) : null}

          <div className="mt-auto flex flex-wrap items-baseline gap-x-2 gap-y-0.5 pt-2 tabular-nums">
            {product.onSale ? (
              <>
                <span className="text-sm font-semibold text-sale">{formatPKR(product.effectivePrice)}</span>
                <s className="text-xs text-muted-foreground">{formatPKR(product.listPrice)}</s>
              </>
            ) : (
              <span className="text-sm font-semibold text-foreground">{formatPKR(product.effectivePrice)}</span>
            )}
          </div>
        </div>
      </Link>

      <ProductCardActions
        productId={product.id}
        productName={product.name}
        slug={product.slug}
        defaultVariantId={defaultVariantId}
      />

      {product.inStock ? (
        <ProductCardQuickAdd
          productName={product.name}
          slug={product.slug}
          productHref={href}
          quickAdd={product.quickAdd}
          whatsappUrl={whatsappUrl}
          whatsappProductMessage={whatsappProductMessage}
          track={{ id: product.id, name: product.name, price: product.effectivePrice, category: product.category.name }}
        />
      ) : null}

      <ProductCardSwatches swatches={product.swatches} />
    </article>
  );
}

function CardBadge({
  variant,
  className,
  children,
}: {
  variant: "secondary" | "sale" | "default";
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="pointer-events-none absolute top-2.5 start-2.5">
      <Badge variant={variant} className={cn("h-auto rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold lg:rounded-md lg:px-2.5 lg:py-1", className)}>
        {children}
      </Badge>
    </div>
  );
}

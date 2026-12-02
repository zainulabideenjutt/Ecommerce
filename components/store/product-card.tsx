import Link from "next/link";
import Package from "lucide-react/icons/package";
import { Badge } from "@/components/ui/badge";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { formatPKR } from "@/shared/money";
import type { StorefrontProductCard } from "@/shared/storefront";

export interface ProductCardProps {
  product: StorefrontProductCard;
  priority?: boolean;
  className?: string;
}

export function ProductCard({ product, priority = false, className }: ProductCardProps) {
  const href = `/${product.category.slug}/${product.slug}`;
  const alt = product.image?.alt?.trim() || product.name;

  return (
    <article className={cn("group flex h-full flex-col", className)}>
      <Link
        href={href}
        className="flex h-full flex-col rounded-xl transition-transform duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <div className="relative aspect-[4/5] w-full overflow-hidden rounded-xl border border-border/70 bg-muted">
          {product.image ? (
            <img
              src={product.image.src}
              srcSet={product.image.srcSet}
              sizes="(min-width: 1024px) 24vw, (min-width: 640px) 31vw, 47vw"
              alt={alt}
              width={640}
              height={800}
              loading={priority ? "eager" : "lazy"}
              decoding="async"
              className={cn(
                "h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]",
                !product.inStock && "opacity-75",
              )}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-muted-foreground/60">
              <Package aria-hidden className="size-10 stroke-[1.5]" />
            </div>
          )}

          {!product.inStock || (product.onSale && product.discountPercent > 0) ? (
            <div className="pointer-events-none absolute top-2.5 start-2.5 flex flex-wrap gap-1.5">
              {!product.inStock ? (
                <Badge variant="destructive">{t("catalog.badge.outOfStock")}</Badge>
              ) : product.onSale && product.discountPercent > 0 ? (
                <Badge variant="sale">{t("catalog.badge.sale", { percent: product.discountPercent })}</Badge>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex flex-1 flex-col pt-3">
          {product.brand ? (
            <p className="truncate text-xs text-muted-foreground">{product.brand.name}</p>
          ) : null}

          <h3 className="mt-0.5 line-clamp-2 text-sm leading-snug font-medium text-foreground transition-colors group-hover:text-primary">
            {product.name}
          </h3>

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
    </article>
  );
}

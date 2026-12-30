import Link from "next/link";
import ArrowRight from "lucide-react/icons/arrow-right";
import ChevronRight from "lucide-react/icons/chevron-right";
import LayoutGrid from "lucide-react/icons/layout-grid";
import { routes } from "@/components/store/links";
import { ProductCard } from "@/components/store/product-card";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { HomeSectionKey, StorefrontHomeSection } from "@/shared/storefront";

function itemCountLabel(count: number): string {
  return count === 1 ? t("home.categories.itemCountOne") : t("home.categories.itemCountMany", { count });
}

const sectionMeta: Record<
  HomeSectionKey,
  { kickerKey: Parameters<typeof t>[0]; href: string }
> = {
  category_tiles: { kickerKey: "home.sectionKicker.categories", href: routes.shop },
  featured: { kickerKey: "home.sectionKicker.featured", href: "/shop?featured=1" },
  new_arrivals: { kickerKey: "home.sectionKicker.newArrivals", href: routes.newArrivals },
  on_sale: { kickerKey: "home.sectionKicker.onSale", href: routes.onSale },
};

export function HomeSections({
  sections,
  whatsappUrl = null,
  whatsappProductMessage,
  prioritizeFirstSection = false,
}: {
  sections: StorefrontHomeSection[];
  whatsappUrl?: string | null;
  whatsappProductMessage?: string;
  prioritizeFirstSection?: boolean;
}) {
  const visibleSections = sections.filter((section) =>
    section.key === "category_tiles" ? section.categories.length > 0 : section.products.length > 0,
  );

  if (visibleSections.length === 0) return null;

  return (
    <div className="flex flex-col gap-7 pb-7 lg:gap-20 lg:pb-20">
      {visibleSections.map((section, sectionIdx) => {
        const isFirstPriority = prioritizeFirstSection && sectionIdx === 0;
        const headingId = `home-section-${section.key}`;
        const meta = sectionMeta[section.key];
        const isCategories = section.key === "category_tiles";

        const header = (
          <div className="mb-4 flex items-baseline justify-between gap-4 lg:mb-8 lg:items-end">
            <div>
              <p className="mb-1 hidden font-mono text-xs tracking-widest text-muted-foreground uppercase lg:block">
                {t(meta.kickerKey)}
              </p>
              <h2 id={headingId} className="text-lg font-semibold tracking-tight lg:text-3xl">
                {section.title}
              </h2>
            </div>
            <Link
              href={meta.href}
              prefetch={false}
              className={cn(
                "min-h-11 shrink-0 items-center gap-1 text-xs font-semibold text-brand underline-offset-4 hover:underline lg:inline-flex lg:min-h-9 lg:text-sm lg:font-medium",
                isCategories ? "hidden" : "inline-flex",
              )}
            >
              <span>{isCategories ? t("home.section.browseAll") : t("home.section.viewAll")}</span>
              <ChevronRight aria-hidden className="size-4 lg:hidden" />
              <ArrowRight aria-hidden className="hidden size-4 lg:block" />
            </Link>
          </div>
        );

        if (section.key === "category_tiles") {
          return (
            <section key={section.key} aria-labelledby={headingId} className={cn("mx-auto w-full max-w-7xl lg:px-12", sectionIdx > 0 && "cv-auto")}>
              <div className="px-4 lg:px-0">{header}</div>
              {/* A swipeable strip below lg, a four-column grid on desktop. */}
              <ul className="flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 lg:grid lg:grid-cols-4 lg:gap-6 lg:overflow-visible lg:px-0 lg:pb-0">
                {section.categories.map((cat, catIdx) => (
                  <li key={cat.id} className="w-36 shrink-0 snap-start sm:w-48 lg:w-auto">
                    <Link
                      href={`/${cat.slug}`}
                      prefetch={false}
                      aria-label={t("home.section.shopCategory", { name: cat.name })}
                      className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                    >
                      <div className="mb-2 aspect-square w-full overflow-hidden rounded-xl bg-surface-mid lg:mb-3">
                        {cat.image ? (
                          <img
                            src={cat.image.src}
                            srcSet={cat.image.srcSet}
                            sizes="(min-width: 1024px) 24vw, (min-width: 640px) 192px, 144px"
                            alt={cat.name}
                            width={640}
                            height={640}
                            loading={isFirstPriority && catIdx < 4 ? "eager" : "lazy"}
                            fetchPriority={isFirstPriority && catIdx < 4 ? "high" : "low"}
                            decoding="async"
                            className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-muted-foreground/60">
                            <LayoutGrid aria-hidden className="size-8 stroke-[1.5]" />
                          </div>
                        )}
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-sm font-medium text-foreground transition-colors group-hover:text-brand lg:text-base lg:font-semibold">
                          {cat.name}
                        </span>
                        <span className="hidden shrink-0 font-mono text-xs text-muted-foreground tabular-nums lg:inline">
                          {itemCountLabel(cat.productCount)}
                        </span>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        }

        return (
          <section
            key={section.key}
            aria-labelledby={headingId}
            className={cn("mx-auto w-full max-w-7xl px-4 lg:px-12", sectionIdx > 0 && "cv-auto")}
          >
            {header}
            <ul className="grid grid-cols-2 gap-x-3 gap-y-6 md:grid-cols-3 lg:grid-cols-4 lg:gap-x-6">
              {section.products.map((product, productIdx) => (
                <li key={product.id}>
                  <ProductCard
                    product={product}
                    priority={isFirstPriority && productIdx < 4}
                    whatsappUrl={whatsappUrl}
                    whatsappProductMessage={whatsappProductMessage}
                  />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

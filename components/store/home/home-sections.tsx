import Link from "next/link";
import LayoutGrid from "lucide-react/icons/layout-grid";
import { ProductCard } from "@/components/store/product-card";
import { t } from "@/i18n";
import type { StorefrontHomeSection } from "@/shared/storefront";

function itemCountLabel(count: number): string {
  return count === 1 ? t("home.categories.itemCountOne") : t("home.categories.itemCountMany", { count });
}

export function HomeSections({ sections }: { sections: StorefrontHomeSection[] }) {
  const visibleSections = sections.filter((section) =>
    section.key === "category_tiles" ? section.categories.length > 0 : section.products.length > 0,
  );

  if (visibleSections.length === 0) return null;

  return (
    <div className="divide-y divide-border/70 border-b">
      {visibleSections.map((section) => {
        const headingId = `home-section-${section.key}`;

        if (section.key === "category_tiles") {
          return (
            <section
              key={section.key}
              aria-labelledby={headingId}
              className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:py-14"
            >
              <div className="mb-6 flex items-end justify-between gap-4">
                <h2 id={headingId} className="text-2xl font-semibold tracking-tight sm:text-3xl">
                  {section.title}
                </h2>
              </div>

              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
                {section.categories.map((cat) => (
                  <li key={cat.id}>
                    <Link
                      href={`/${cat.slug}`}
                      aria-label={t("home.section.shopCategory", { name: cat.name })}
                      className="group flex h-full flex-col overflow-hidden rounded-xl border bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                    >
                      <div className="aspect-[4/3] w-full overflow-hidden bg-muted">
                        {cat.image ? (
                          <img
                            src={cat.image.src}
                            srcSet={cat.image.srcSet}
                            sizes="(min-width: 1024px) 24vw, (min-width: 640px) 31vw, 47vw"
                            alt={cat.name}
                            width={640}
                            height={480}
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-muted-foreground/60">
                            <LayoutGrid aria-hidden className="size-8 stroke-[1.5]" />
                          </div>
                        )}
                      </div>

                      <div className="flex flex-1 items-center justify-between gap-2 p-3 sm:p-4">
                        <span className="truncate text-sm font-medium text-foreground transition-colors group-hover:text-primary sm:text-base">
                          {cat.name}
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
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
            className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:py-14"
          >
            <div className="mb-6 flex items-end justify-between gap-4">
              <h2 id={headingId} className="text-2xl font-semibold tracking-tight sm:text-3xl">
                {section.title}
              </h2>
            </div>

            <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-8 lg:grid-cols-4 lg:gap-x-6">
              {section.products.map((product) => (
                <li key={product.id}>
                  <ProductCard product={product} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

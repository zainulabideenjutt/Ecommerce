"use client";

import Link from "next/link";
import ArrowRight from "lucide-react/icons/arrow-right";
import ArrowUpRight from "lucide-react/icons/arrow-up-right";
import Tag from "lucide-react/icons/tag";
import { t } from "@/i18n/store";
import type { StorefrontCategory } from "@/shared/storefront";

function itemCountLabel(count: number): string {
  return count === 1 ? t("home.categories.itemCountOne") : t("home.categories.itemCountMany", { count });
}

export function MegaMenuPanel({
  panelId,
  activeCategory,
  onMouseEnter,
  onClose,
}: {
  panelId: string;
  activeCategory: StorefrontCategory;
  onMouseEnter: () => void;
  onClose: () => void;
}) {
  const activeChildren = activeCategory.children ?? [];
  const featuredSubcategories = [
    ...activeChildren.filter((sub) => Boolean(sub.image)),
    ...activeChildren.filter((sub) => !sub.image),
  ].slice(0, 2);

  return (
    <div
      id={panelId}
      onMouseEnter={onMouseEnter}
      className="absolute inset-x-0 top-full z-40 pt-1 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-1"
    >
      <div className="mx-auto max-w-7xl px-6 lg:px-12">
        <div className="grid grid-cols-12 items-stretch gap-8 rounded-xl bg-popover p-8 text-popover-foreground shadow-xl">
          <div className="col-span-4 flex flex-col justify-between">
            <div>
              <div className="mb-4 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold tracking-widest text-brand uppercase">
                  {t("nav.collectionKicker", { name: activeCategory.name })}
                </p>
                <p className="font-mono text-[0.6875rem] text-muted-foreground uppercase tabular-nums">
                  {t("nav.categoryCount", { count: String(activeChildren.length).padStart(2, "0") })}
                </p>
              </div>
              <ul className="flex flex-col gap-1">
                {activeChildren.map((sub) => (
                  <li key={sub.id}>
                    <Link
                      href={`/${sub.slug}`}
                      prefetch={false}
                      onClick={onClose}
                      className="group flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:bg-surface focus-visible:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="truncate">{sub.name}</span>
                      <ArrowRight aria-hidden className="size-4 shrink-0 opacity-60 group-hover:opacity-100" />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            <Link
              href={`/${activeCategory.slug}`}
              prefetch={false}
              onClick={onClose}
              className="mt-8 inline-flex w-fit items-center gap-2 rounded-md text-sm font-semibold text-brand underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>{t("nav.viewAllCategory", { name: activeCategory.name })}</span>
              <ArrowUpRight aria-hidden className="size-4" />
            </Link>
          </div>

          <div className="col-span-8 grid grid-cols-2 gap-5">
            {featuredSubcategories.map((sub) => (
              <Link
                key={sub.id}
                href={`/${sub.slug}`}
                prefetch={false}
                onClick={onClose}
                className="group relative block aspect-[16/10] overflow-hidden rounded-xl bg-surface-mid focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                {sub.image ? (
                  <>
                    <img
                      src={sub.image.src}
                      srcSet={sub.image.srcSet}
                      sizes="(min-width: 1280px) 28vw, 40vw"
                      alt=""
                      width={640}
                      height={400}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-105"
                    />
                    <div aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
                    <div className="absolute inset-x-4 bottom-4 flex items-end justify-between gap-3 text-white">
                      <div className="min-w-0">
                        <p className="text-[0.6875rem] tracking-widest uppercase opacity-80">
                          {sub.productCount > 0 ? itemCountLabel(sub.productCount) : activeCategory.name}
                        </p>
                        <p className="truncate text-base font-semibold tracking-tight">{sub.name}</p>
                      </div>
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white/90 text-black">
                        <ArrowRight aria-hidden className="size-4" />
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="flex h-full w-full flex-col justify-between bg-surface-mid p-4 text-foreground transition-colors group-hover:bg-surface-high">
                    <Tag aria-hidden className="size-6 text-brand" />
                    <div className="flex items-end justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[0.6875rem] tracking-widest text-muted-foreground uppercase">
                          {sub.productCount > 0 ? itemCountLabel(sub.productCount) : activeCategory.name}
                        </p>
                        <p className="truncate text-base font-semibold tracking-tight">{sub.name}</p>
                      </div>
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-background text-foreground shadow-xs">
                        <ArrowRight aria-hidden className="size-4" />
                      </span>
                    </div>
                  </div>
                )}
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

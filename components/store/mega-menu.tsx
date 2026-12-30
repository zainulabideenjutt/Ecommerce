"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import ArrowRight from "lucide-react/icons/arrow-right";
import ArrowUpRight from "lucide-react/icons/arrow-up-right";
import Tag from "lucide-react/icons/tag";
import { t } from "@/i18n/store";
import { cn } from "@/lib/utils";
import type { StorefrontCategory } from "@/shared/storefront";
import { routes } from "./links";

const navItemClass =
  "inline-flex min-h-11 items-center rounded-lg px-3 text-sm whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-9";
const navIdleClass = "text-muted-foreground hover:text-foreground";
const navActiveClass = "bg-primary-soft font-semibold text-primary-foreground";

function itemCountLabel(count: number): string {
  return count === 1 ? t("home.categories.itemCountOne") : t("home.categories.itemCountMany", { count });
}

// The header row stays on one line; further categories are reached through Shop All.
const HEADER_CATEGORY_LIMIT = 4;

export function MegaMenu({ categories: allCategories }: { categories: StorefrontCategory[] }) {
  const categories = allCategories.slice(0, HEADER_CATEGORY_LIMIT);
  const [openId, setOpenId] = useState<number | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const triggerRefs = useRef<Map<number, HTMLButtonElement | null>>(new Map());
  const pathname = usePathname();
  const baseId = useId();

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleClose = () => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpenId(null);
      closeTimerRef.current = null;
    }, 150);
  };

  const openCategory = (id: number) => {
    clearCloseTimer();
    setOpenId(id);
  };

  useEffect(() => {
    setOpenId(null);
  }, [pathname]);

  useEffect(() => {
    return () => clearCloseTimer();
  }, []);

  useEffect(() => {
    if (openId === null) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(event.target as Node)) {
        setOpenId(null);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        const trigger = triggerRefs.current.get(openId);
        setOpenId(null);
        trigger?.focus();
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openId]);

  const activeCategory = categories.find((cat) => cat.id === openId && (cat.children?.length ?? 0) > 0) ?? null;
  const activeChildren = activeCategory?.children ?? [];
  const featuredSubcategories = [
    ...activeChildren.filter((sub) => Boolean(sub.image)),
    ...activeChildren.filter((sub) => !sub.image),
  ].slice(0, 2);

  return (
    <nav
      ref={navRef}
      aria-label={t("nav.categories")}
      className="relative hidden lg:block"
      onMouseLeave={scheduleClose}
      onMouseEnter={clearCloseTimer}
    >
      <div className="mx-auto flex min-h-12 max-w-7xl items-center justify-center px-6 lg:px-12">
        <ul className="flex flex-wrap items-center justify-center gap-x-6">
          <li onMouseEnter={() => setOpenId(null)}>
            <Link
              href={routes.shop}
              aria-current={pathname === routes.shop ? "page" : undefined}
              className={cn(
                navItemClass,
                pathname === routes.shop ? navActiveClass : navIdleClass,
              )}
            >
              {t("footer.shopAll")}
            </Link>
          </li>

          {categories.map((cat) => {
            const hasChildren = (cat.children?.length ?? 0) > 0;
            const isOpen = activeCategory?.id === cat.id;
            const isCurrent = pathname === `/${cat.slug}` || pathname.startsWith(`/${cat.slug}/`);
            const panelId = `${baseId}-panel-${cat.id}`;

            if (!hasChildren) {
              return (
                <li key={cat.id} onMouseEnter={() => setOpenId(null)}>
                  <Link
                    href={`/${cat.slug}`}
                    aria-current={isCurrent ? "page" : undefined}
                    className={cn(
                      navItemClass,
                      isCurrent ? navActiveClass : navIdleClass,
                    )}
                  >
                    {cat.name}
                  </Link>
                </li>
              );
            }

            return (
              <li key={cat.id} onMouseEnter={() => openCategory(cat.id)}>
                <button
                  ref={(node) => {
                    triggerRefs.current.set(cat.id, node);
                  }}
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => setOpenId((prev) => (prev === cat.id ? null : cat.id))}
                  className={cn(
                    navItemClass,
                    isCurrent ? navActiveClass : isOpen ? "bg-surface-mid text-foreground" : navIdleClass,
                  )}
                >
                  {cat.name}
                </button>
              </li>
            );
          })}

          <li onMouseEnter={() => setOpenId(null)}>
            <Link href={routes.newArrivals} className={cn(navItemClass, navIdleClass)}>
              {t("nav.newArrivals")}
            </Link>
          </li>

          <li onMouseEnter={() => setOpenId(null)}>
            <Link href={routes.onSale} className={cn(navItemClass, navIdleClass)}>
              {t("nav.onSale")}
            </Link>
          </li>
        </ul>
      </div>

      {activeCategory ? (
        <div
          id={`${baseId}-panel-${activeCategory.id}`}
          onMouseEnter={clearCloseTimer}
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
                          onClick={() => setOpenId(null)}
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
                  onClick={() => setOpenId(null)}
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
                    onClick={() => setOpenId(null)}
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
      ) : null}
    </nav>
  );
}

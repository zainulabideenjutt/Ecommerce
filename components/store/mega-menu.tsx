"use client";

import { lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { t } from "@/i18n/store";
import { cn } from "@/lib/utils";
import type { StorefrontCategory } from "@/shared/storefront";
import { routes } from "./links";

const LazyMegaMenuPanel = lazy(() =>
  import("./mega-menu-panel").then((m) => ({ default: m.MegaMenuPanel })),
);

const navItemClass =
  "inline-flex min-h-11 items-center rounded-lg px-3 text-sm whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-9";
const navIdleClass = "text-muted-foreground hover:text-foreground";
const navActiveClass = "bg-primary-soft font-semibold text-primary-foreground";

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
              prefetch={false}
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
                    prefetch={false}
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
            <Link href={routes.newArrivals} prefetch={false} className={cn(navItemClass, navIdleClass)}>
              {t("nav.newArrivals")}
            </Link>
          </li>

          <li onMouseEnter={() => setOpenId(null)}>
            <Link href={routes.onSale} prefetch={false} className={cn(navItemClass, navIdleClass)}>
              {t("nav.onSale")}
            </Link>
          </li>
        </ul>
      </div>

      {activeCategory ? (
        <Suspense fallback={null}>
          <LazyMegaMenuPanel
            panelId={`${baseId}-panel-${activeCategory.id}`}
            activeCategory={activeCategory}
            onMouseEnter={clearCloseTimer}
            onClose={() => setOpenId(null)}
          />
        </Suspense>
      ) : null}
    </nav>
  );
}

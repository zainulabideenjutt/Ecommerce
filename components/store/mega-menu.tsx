"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import ArrowRight from "lucide-react/icons/arrow-right";
import ChevronDown from "lucide-react/icons/chevron-down";
import Tag from "lucide-react/icons/tag";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { StorefrontCategory } from "@/shared/storefront";

function itemCountLabel(count: number): string {
  return count === 1 ? t("home.categories.itemCountOne") : t("home.categories.itemCountMany", { count });
}

export function MegaMenu({ categories }: { categories: StorefrontCategory[] }) {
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

  if (categories.length === 0) return null;

  const activeCategory = categories.find((cat) => cat.id === openId && (cat.children?.length ?? 0) > 0) ?? null;

  return (
    <nav
      ref={navRef}
      aria-label={t("nav.categories")}
      className="relative hidden border-t border-border/70 lg:block"
      onMouseLeave={scheduleClose}
      onMouseEnter={clearCloseTimer}
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <ul className="flex flex-wrap items-center gap-x-1">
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
                    className={cn(
                      "inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isCurrent ? "text-primary" : "text-foreground/85",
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
                    "inline-flex min-h-11 items-center gap-1 rounded-md px-3 text-sm font-medium transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isOpen || isCurrent ? "bg-muted/70 text-primary" : "text-foreground/85",
                  )}
                >
                  <span>{cat.name}</span>
                  <ChevronDown
                    aria-hidden
                    className={cn("size-4 transition-transform duration-150", isOpen && "rotate-180")}
                  />
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {activeCategory ? (
        <div
          id={`${baseId}-panel-${activeCategory.id}`}
          onMouseEnter={clearCloseTimer}
          className="absolute inset-x-0 top-full z-40 border-b bg-popover text-popover-foreground shadow-lg"
        >
          <div className="mx-auto max-w-7xl px-6 py-6">
            <div className="mb-4 flex items-center justify-between gap-4 border-b pb-3">
              <div>
                <p className="text-sm font-semibold text-foreground">{activeCategory.name}</p>
                {activeCategory.productCount > 0 ? (
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {itemCountLabel(activeCategory.productCount)}
                  </p>
                ) : null}
              </div>
              <Link
                href={`/${activeCategory.slug}`}
                onClick={() => setOpenId(null)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-primary transition-colors hover:bg-brand-soft hover:text-brand-soft-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>{t("nav.viewAllCategory", { name: activeCategory.name })}</span>
                <ArrowRight aria-hidden className="size-4" />
              </Link>
            </div>

            <ul className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              {activeCategory.children?.map((sub) => (
                <li key={sub.id}>
                  <Link
                    href={`/${sub.slug}`}
                    onClick={() => setOpenId(null)}
                    className="group flex min-h-11 items-center gap-3 rounded-lg border border-transparent p-2 transition-colors hover:border-border hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground/70">
                      {sub.image ? (
                        <img
                          src={sub.image.src}
                          srcSet={sub.image.srcSet}
                          sizes="48px"
                          alt={sub.name}
                          width={48}
                          height={48}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />
                      ) : (
                        <Tag aria-hidden className="size-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground transition-colors group-hover:text-primary">
                        {sub.name}
                      </p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {itemCountLabel(sub.productCount)}
                      </p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
    </nav>
  );
}

"use client";

import Link from "next/link";
import { Fragment, useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { resolveAdminBreadcrumbs } from "./admin-nav";

export { resolveAdminBreadcrumbs, type AdminCrumb } from "./admin-nav";

// The URL only holds database ids; detail pages hand the header a readable last crumb.
let override: string | null = null;
const listeners = new Set<() => void>();
function setOverride(value: string | null) {
  override = value;
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function CrumbLabel({ value }: { value: string }) {
  useEffect(() => {
    setOverride(value);
    return () => setOverride(null);
  }, [value]);
  return null;
}

// A count shown beside the page name in the phone header.
let chip: number | null = null;
function setChip(value: number | null) {
  chip = value;
  for (const listener of listeners) listener();
}

export function CrumbChip({ value }: { value: number }) {
  useEffect(() => {
    setChip(value);
    return () => setChip(null);
  }, [value]);
  return null;
}

export function AdminHeaderBreadcrumbs({ className }: { className?: string }) {
  const pathname = usePathname() ?? "/admin";
  const label = useSyncExternalStore(subscribe, () => override, () => null);
  const count = useSyncExternalStore(subscribe, () => chip, () => null);
  const resolved = resolveAdminBreadcrumbs(pathname);
  const crumbs = label ? resolved.map((c, i) => (i === resolved.length - 1 ? { ...c, label } : c)) : resolved;

  return (
    <nav aria-label="Breadcrumb" className={cn("min-w-0 flex-1 overflow-hidden", className)}>
      <ol className="flex min-w-0 items-center gap-1.5 text-sm">
        {/* Phones show only the page name, large. */}
        {crumbs.map((crumb, index) => {
          const isLast = index === crumbs.length - 1;
          const hideOnTiny = !isLast && crumbs.length > 2 && index === 0;
          return (
            <Fragment key={`${crumb.label}-${index}`}>
              {index > 0 ? (
                <li aria-hidden className={cn("text-muted-foreground/60 select-none max-md:hidden", hideOnTiny && "hidden sm:inline")}>
                  /
                </li>
              ) : null}
              <li className={cn("min-w-0", hideOnTiny && "hidden sm:inline-flex", isLast ? "truncate max-md:text-lg" : "max-md:hidden")}>
                {crumb.href && !isLast ? (
                  <Link
                    href={crumb.href}
                    className="truncate text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {crumb.label}
                  </Link>
                ) : (
                  <span className="truncate font-medium text-foreground">{crumb.label}</span>
                )}
              </li>
            </Fragment>
          );
        })}
        {count !== null ? (
          <li className="rounded-full bg-brand-container px-2.5 py-0.5 text-xs font-semibold text-brand-container-foreground tabular-nums md:hidden">
            {count}
          </li>
        ) : null}
      </ol>
    </nav>
  );
}

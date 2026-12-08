"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/admin/settings/store", labelKey: "settings.ui.nav.store" },
  { href: "/admin/settings/delivery", labelKey: "settings.tabs.delivery" },
  { href: "/admin/settings/payments", labelKey: "settings.ui.nav.payments" },
  { href: "/admin/settings/notifications", labelKey: "notifications.ui.nav" },
  { href: "/admin/settings/coupons", labelKey: "admin.nav.coupons" },
] as const;

const itemClass = "relative inline-flex min-h-11 shrink-0 items-center gap-1.5 px-3 text-sm font-medium whitespace-nowrap";

// Stitch: "Admin Settings (Coupons)". Underlined tabs that stay mounted in the settings layout.
export function SettingsNav() {
  const pathname = usePathname();
  // Highlight the clicked tab at once, before its content has arrived.
  const [clicked, setClicked] = useState<string | null>(null);
  const current = clicked ?? pathname;
  const activeRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    setClicked(null);
    // On phones the bar scrolls sideways: keep the open section's tab in view.
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pathname]);

  return (
    <nav aria-label={t("settings.tabs.aria")} className="mb-6 flex w-full gap-1 overflow-x-auto border-b border-border">
      {TABS.map((tab) => {
        const active = current === tab.href;
        return (
          <Link
            key={tab.href}
            ref={active ? activeRef : undefined}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && tab.href !== pathname) setClicked(tab.href);
            }}
            className={cn(
              itemClass,
              "transition-colors",
              active
                ? "font-semibold text-brand after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-brand"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t(tab.labelKey)}
          </Link>
        );
      })}
      <span aria-disabled="true" className={cn(itemClass, "cursor-not-allowed text-muted-foreground/60 select-none")}>
        <span>{t("settings.tabs.courier")}</span>
        <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
          {t("common.soon")}
        </Badge>
      </span>
    </nav>
  );
}

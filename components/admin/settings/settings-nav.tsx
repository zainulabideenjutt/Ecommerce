import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";

export type SettingsNavKey = "store" | "delivery" | "payments" | "notifications";

const SETTINGS_NAV_COPY = {
  ariaLabel: "Settings sections",
  deliveryLabel: "Delivery & Cities",
  courierSoon: "Courier (Leopards)",
  soonBadge: "Soon",
} as const;

export function SettingsNav({ current }: { current: SettingsNavKey }) {
  const links = [
    { key: "store" as const, href: "/admin/settings/store", label: t("settings.ui.nav.store") },
    { key: "delivery" as const, href: "/admin/settings/delivery", label: SETTINGS_NAV_COPY.deliveryLabel },
    { key: "payments" as const, href: "/admin/settings/payments", label: t("settings.ui.nav.payments") },
    { key: "notifications" as const, href: "/admin/settings/notifications", label: t("notifications.ui.nav") },
  ];

  const soonItems = [SETTINGS_NAV_COPY.courierSoon];
  const itemClass = "relative inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-4 text-sm font-medium whitespace-nowrap lg:min-h-10";

  return (
    <nav aria-label={SETTINGS_NAV_COPY.ariaLabel} className="mb-6 flex w-full gap-1 overflow-x-auto rounded-xl bg-surface p-1.5">
      {links.map((tab) => {
        const active = tab.key === current;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              itemClass,
              "transition-colors",
              active
                ? "bg-surface-lowest text-brand shadow-card after:absolute after:inset-x-3 after:bottom-1 after:h-0.5 after:rounded-full after:bg-brand"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
      {soonItems.map((label) => (
        <span key={label} aria-disabled="true" className={cn(itemClass, "cursor-not-allowed text-muted-foreground/60 select-none")}>
          <span>{label}</span>
          <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
            {SETTINGS_NAV_COPY.soonBadge}
          </Badge>
        </span>
      ))}
      <Link href="/admin/coupons" className={cn(itemClass, "text-muted-foreground transition-colors hover:text-foreground")}>
        {t("admin.nav.coupons")}
      </Link>
    </nav>
  );
}

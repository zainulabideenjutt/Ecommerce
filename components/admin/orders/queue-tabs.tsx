import Link from "next/link";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { OrderStatus } from "@/shared/orders";

export type OrderQueueTabKey = "all" | "pending" | OrderStatus;

// Horizontal 8-status queue tabs matching Stitch admin-orders-list & admin-mobile-orders.
export function QueueTabs({ current, pendingCount }: { current: OrderQueueTabKey; pendingCount: number }) {
  const normalized: OrderQueueTabKey = current === "pending_confirmation" ? "pending" : current;
  const tabs: Array<{ key: OrderQueueTabKey; href: string; label: string }> = [
    { key: "all", href: "/admin/orders", label: t("adminOrders.ui.tabs.all") },
    { key: "pending", href: "/admin/orders/pending", label: t("adminOrders.ui.tabs.pending", { count: pendingCount }) },
    { key: "confirmed", href: "/admin/orders?status=confirmed", label: t("orders.server.status.confirmed") },
    { key: "packed", href: "/admin/orders?status=packed", label: t("orders.server.status.packed") },
    { key: "shipped", href: "/admin/orders?status=shipped", label: t("orders.server.status.shipped") },
    { key: "delivered", href: "/admin/orders?status=delivered", label: t("orders.server.status.delivered") },
    { key: "returned", href: "/admin/orders?status=returned", label: t("orders.server.status.returned") },
    { key: "cancelled", href: "/admin/orders?status=cancelled", label: t("orders.server.status.cancelled") },
  ];

  return (
    <nav
      aria-label={t("adminOrders.ui.tabs.label")}
      className="mb-5 flex w-full max-w-full items-center gap-1 overflow-x-auto rounded-xl bg-surface p-1.5 max-lg:mb-4 max-lg:gap-2 max-lg:bg-transparent max-lg:p-0"
    >
      {tabs.map((tab) => {
        const active = tab.key === normalized;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 shrink-0 items-center rounded-lg px-4 text-sm font-medium whitespace-nowrap transition-colors tabular-nums lg:min-h-8 max-lg:rounded-full",
              active
                ? "bg-foreground text-background shadow-sm max-lg:bg-brand max-lg:text-primary-foreground"
                : "text-muted-foreground hover:text-foreground max-lg:bg-surface-mid",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

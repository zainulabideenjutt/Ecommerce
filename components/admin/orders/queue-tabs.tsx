import Link from "next/link";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";

// "All orders / Pending confirmation (n)" switch above the orders list and the queue.
export function QueueTabs({ current, pendingCount }: { current: "all" | "pending"; pendingCount: number }) {
  const tabs = [
    { key: "all", href: "/admin/orders", label: t("adminOrders.ui.tabs.all") },
    { key: "pending", href: "/admin/orders/pending", label: t("adminOrders.ui.tabs.pending", { count: pendingCount }) },
  ] as const;
  return (
    <nav aria-label={t("adminOrders.ui.tabs.label")} className="mb-4 inline-flex w-fit max-w-full overflow-x-auto rounded-lg bg-muted p-[3px]">
      {tabs.map((tab) => {
        const active = tab.key === current;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 shrink-0 items-center rounded-md px-3 text-sm font-medium transition-colors lg:min-h-8",
              active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

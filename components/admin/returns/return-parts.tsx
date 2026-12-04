import ChevronRight from "lucide-react/icons/chevron-right";
import Search from "lucide-react/icons/search";
import Undo2 from "lucide-react/icons/undo-2";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { displayPhone } from "@/shared/phone";
import type { AdminReturnListResult, AdminReturnRow, AdminReturnTab, ReturnStatus, ReturnType } from "@/shared/returns";

// Server-rendered pieces of /admin/returns (Stitch "Zain Wear — Admin Returns"). FR-R.4, FR-R.5.

const STATUS_VARIANT: Record<ReturnStatus, "warning" | "brand" | "destructive" | "secondary"> = {
  requested: "warning",
  approved: "brand",
  received: "brand",
  rejected: "destructive",
  completed: "secondary",
};

export function ReturnStatusBadge({ status, label, testId }: { status: ReturnStatus; label: string; testId?: string }) {
  return (
    <Badge variant={STATUS_VARIANT[status]} data-testid={testId}>
      {label}
    </Badge>
  );
}

export function ReturnTypeBadge({ type }: { type: ReturnType }) {
  return (
    <Badge variant={type === "exchange" ? "brand" : "outline"} className={type === "return" ? "bg-surface" : undefined}>
      {t(`returns.type.${type}`)}
    </Badge>
  );
}

const pktDate = new Intl.DateTimeFormat("en-PK", { day: "numeric", month: "short", timeZone: "Asia/Karachi" });
const pktTime = new Intl.DateTimeFormat("en-PK", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Karachi" });
/** "3 Dec, 4:10 pm" */
export const shortDateTime = (ms: number) => `${pktDate.format(ms)}, ${pktTime.format(ms).toLowerCase()}`;

const itemsText = (n: number) => (n === 1 ? t("returns.ui.itemOne") : t("returns.ui.itemMany", { count: n }));

export function ReturnTabs({ current, counts, q }: { current: AdminReturnTab; counts: AdminReturnListResult["counts"]; q?: string }) {
  const tabs: Array<{ key: AdminReturnTab; label: string; count?: number }> = [
    { key: "requested", label: t("returns.status.requested"), count: counts.requested },
    { key: "approved", label: t("returns.status.approved"), count: counts.approved },
    { key: "rejected", label: t("returns.status.rejected") },
    { key: "completed", label: t("returns.status.completed") },
    { key: "all", label: t("returns.ui.tabAll") },
  ];
  const href = (key: AdminReturnTab) => {
    const sp = new URLSearchParams();
    if (key !== "requested") sp.set("tab", key);
    if (q) sp.set("q", q);
    const s = sp.toString();
    return `/admin/returns${s ? `?${s}` : ""}`;
  };
  return (
    <nav aria-label={t("returns.ui.tabsLabel")} className="flex max-w-full items-center gap-1 overflow-x-auto border-b">
      {tabs.map((tab) => {
        const active = tab.key === current;
        return (
          <Link
            key={tab.key}
            href={href(tab.key)}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-3 text-sm font-medium whitespace-nowrap transition-colors lg:min-h-10",
              active ? "border-brand text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
            {tab.count ? (
              <span className={cn("rounded-full px-1.5 text-xs tabular-nums", active ? "bg-brand-soft text-brand-soft-foreground" : "bg-surface-mid")}>{tab.count}</span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

export function ReturnSearch({ tab, q }: { tab: AdminReturnTab; q?: string }) {
  return (
    <form action="/admin/returns" role="search" className="w-full lg:w-64">
      {tab !== "requested" ? <input type="hidden" name="tab" value={tab} /> : null}
      <InputGroup className="h-11 bg-card lg:h-9">
        <InputGroupAddon>
          <Search aria-hidden />
        </InputGroupAddon>
        <InputGroupInput name="q" type="search" defaultValue={q} placeholder={t("returns.ui.searchPlaceholder")} aria-label={t("returns.ui.searchPlaceholder")} />
      </InputGroup>
    </form>
  );
}

export function ReturnList({ rows, total, page, pageSize }: { rows: AdminReturnRow[]; total: number; page: number; pageSize: number }) {
  if (rows.length === 0) {
    return (
      <Empty className="rounded-xl bg-card shadow-card">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Undo2 aria-hidden />
          </EmptyMedia>
          <EmptyTitle>{t("returns.ui.emptyTitle")}</EmptyTitle>
          <EmptyDescription>{t("returns.ui.emptyBody")}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  const from = (page - 1) * pageSize + 1;
  const to = from + rows.length - 1;
  return (
    <>
      <div className="hidden overflow-hidden rounded-xl border bg-card lg:block">
        <Table aria-label={t("returns.ui.title")}>
          <TableHeader className="bg-surface/60">
            <TableRow className="hover:bg-transparent">
              <TableHead className="px-4">{t("returns.ui.col.request")}</TableHead>
              <TableHead>{t("returns.ui.col.order")}</TableHead>
              <TableHead>{t("returns.ui.col.customer")}</TableHead>
              <TableHead>{t("returns.ui.col.type")}</TableHead>
              <TableHead>{t("returns.ui.col.items")}</TableHead>
              <TableHead>{t("returns.ui.col.reason")}</TableHead>
              <TableHead>{t("returns.ui.col.status")}</TableHead>
              <TableHead>{t("returns.ui.col.requested")}</TableHead>
              <TableHead className="w-10">
                <span className="sr-only">{t("returns.ui.open")}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id} data-testid={`return-row-${r.id}`} className="relative">
                <TableCell className="px-4 py-3 font-semibold tabular-nums">#R{r.id}</TableCell>
                <TableCell>
                  <Link href={`/admin/orders/${r.orderId}`} className="relative z-10 font-medium text-brand tabular-nums underline-offset-4 hover:underline">
                    #{r.orderNumber}
                  </Link>
                </TableCell>
                <TableCell>
                  <p className="font-medium">{r.customerName}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">{displayPhone(r.phone)}</p>
                </TableCell>
                <TableCell>
                  <ReturnTypeBadge type={r.type} />
                </TableCell>
                <TableCell className="tabular-nums">{itemsText(r.itemCount)}</TableCell>
                <TableCell>{r.reasonLabel}</TableCell>
                <TableCell>
                  <ReturnStatusBadge status={r.status} label={r.statusLabel} />
                </TableCell>
                <TableCell className="text-xs text-muted-foreground tabular-nums">{shortDateTime(r.createdAt)}</TableCell>
                <TableCell>
                  <Link href={`/admin/returns/${r.id}`} className="after:absolute after:inset-0" aria-label={t("returns.ui.openRequest", { id: r.id })}>
                    <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
                  </Link>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="border-t px-4 py-3 text-xs text-muted-foreground">{t("returns.ui.showing", { from, to, total })}</p>
      </div>

      <ul className="flex flex-col gap-3 lg:hidden" aria-label={t("returns.ui.title")}>
        {rows.map((r) => (
          <li key={r.id} data-testid={`return-card-${r.id}`}>
            <Link href={`/admin/returns/${r.id}`} className="flex flex-col gap-2 rounded-xl bg-card p-4 shadow-card">
              <span className="flex items-center justify-between gap-2">
                <span className="font-semibold tabular-nums">
                  #R{r.id} · #{r.orderNumber}
                </span>
                <ReturnStatusBadge status={r.status} label={r.statusLabel} />
              </span>
              <span className="text-sm">
                {r.customerName} <span className="text-muted-foreground tabular-nums">· {displayPhone(r.phone)}</span>
              </span>
              <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <ReturnTypeBadge type={r.type} />
                <span>{itemsText(r.itemCount)}</span>
                <span>· {r.reasonLabel}</span>
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">{shortDateTime(r.createdAt)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

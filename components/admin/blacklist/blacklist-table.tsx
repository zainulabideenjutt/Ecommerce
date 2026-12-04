"use client";

import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import ShieldCheck from "lucide-react/icons/shield-check";
import Trash2 from "lucide-react/icons/trash-2";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { adminOrdersApi, errorText } from "@/client/admin-orders";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { DataTable } from "@/components/admin/data-table";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { t } from "@/i18n";
import type { BlacklistEntry } from "@/shared/admin-orders";
import { formatDate } from "@/shared/format";
import { displayPhone } from "@/shared/phone";

const features = tableFeatures({});
const helper = createColumnHelper<typeof features, BlacklistEntry>();

function RemoveButton({ entry }: { entry: BlacklistEntry }) {
  const router = useRouter();
  const phone = displayPhone(entry.phone);
  return (
    <ConfirmDialog
      trigger={
        <Button variant="outline" size="sm" className="text-destructive hover:text-destructive">
          <Trash2 aria-hidden />
          {t("adminOrders.ui.blacklistPage.remove")}
        </Button>
      }
      title={t("adminOrders.ui.blacklistPage.removeTitle", { phone })}
      description={t("adminOrders.ui.blacklistPage.removeBody")}
      confirmLabel={t("adminOrders.ui.blacklistPage.remove")}
      pendingLabel={t("adminOrders.ui.blacklistPage.removing")}
      danger
      onConfirm={async () => {
        try {
          await adminOrdersApi.removeFromBlacklist(entry.phone);
        } catch (e) {
          throw new Error(errorText(e, t("adminOrders.ui.actionFailed")));
        }
        toast.success(t("adminOrders.ui.blacklistPage.removed", { phone }));
        router.refresh();
      }}
    />
  );
}

function Counts({ entry }: { entry: BlacklistEntry }) {
  return (
    <span className="tabular-nums">
      {t("adminOrders.ui.blacklistPage.counts", { refused: entry.refusedOrders, total: entry.totalOrders })}
    </span>
  );
}

// FR-A4.2: numbers blocked from COD. Anyone on the team can add; only Admin removes.
export function BlacklistTable({ entries, canRemove, query }: { entries: BlacklistEntry[]; canRemove: boolean; query?: string }) {
  const columns = helper.columns([
    helper.accessor("phone", { header: t("adminOrders.ui.blacklistPage.col.phone"), cell: (info) => <span className="font-medium tabular-nums">{displayPhone(info.getValue())}</span> }),
    helper.accessor("reason", { header: t("adminOrders.ui.blacklistPage.col.reason"), cell: (info) => <span className="line-clamp-2 max-w-xs break-words">{info.getValue() ?? "—"}</span> }),
    helper.display({ id: "orders", header: t("adminOrders.ui.blacklistPage.col.orders"), cell: (info) => <Counts entry={info.row.original} /> }),
    helper.accessor("createdAt", {
      header: t("adminOrders.ui.blacklistPage.col.added"),
      cell: (info) => (
        <span className="flex flex-col text-sm">
          {formatDate(info.getValue())}
          {info.row.original.createdByName ? <span className="text-xs text-muted-foreground">{info.row.original.createdByName}</span> : null}
        </span>
      ),
    }),
    ...(canRemove ? [helper.display({ id: "actions", header: () => <span className="sr-only">{t("adminOrders.ui.blacklistPage.col.actions")}</span>, cell: (info) => <RemoveButton entry={info.row.original} /> })] : []),
  ]);
  const table = useTable({ features, columns, data: entries, getRowId: (r) => r.phone });

  if (entries.length === 0) {
    return (
      <Empty className="bg-surface">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ShieldCheck />
          </EmptyMedia>
          <EmptyTitle>{query ? t("adminOrders.ui.blacklistPage.noMatch") : t("adminOrders.ui.blacklistPage.emptyTitle")}</EmptyTitle>
          <EmptyDescription>{query ? t("adminOrders.ui.blacklistPage.noMatchBody", { q: query }) : t("adminOrders.ui.blacklistPage.emptyBody")}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <>
      <DataTable table={table} label={t("adminOrders.ui.blacklistPage.title")} className="hidden lg:block" rowTestId={(e) => `blacklist-row-${e.phone}`} />
      <ul className="flex flex-col gap-2 lg:hidden" aria-label={t("adminOrders.ui.blacklistPage.title")}>
        {entries.map((e) => (
          <li key={e.phone} data-testid={`blacklist-card-${e.phone}`} className="flex flex-col gap-2 rounded-xl bg-card shadow-card p-3 text-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium tabular-nums">{displayPhone(e.phone)}</p>
                <p className="text-xs text-muted-foreground">
                  {formatDate(e.createdAt)}
                  {e.createdByName ? ` · ${e.createdByName}` : ""}
                </p>
              </div>
              {canRemove ? <RemoveButton entry={e} /> : null}
            </div>
            {e.reason ? <p className="break-words">{e.reason}</p> : null}
            <p className="text-muted-foreground">
              <Counts entry={e} />
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}

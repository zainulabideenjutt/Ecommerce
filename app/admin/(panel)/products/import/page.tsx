import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import ChevronDown from "lucide-react/icons/chevron-down";
import Download from "lucide-react/icons/download";
import LoaderCircle from "lucide-react/icons/loader-circle";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { ImportAutoRefresh, ProductImportUpload } from "@/components/admin/catalog/product-import-upload";
import { BackBar } from "@/components/admin/crumbs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { t, type MessageKey } from "@/i18n";
import { cn } from "@/lib/utils";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { getProductImport, listProductImports } from "@/server/services/product-csv";
import type { ProductImportStatus, ProductImportSummary } from "@/shared/product-import";

export const metadata: Metadata = { title: t("productImport.ui.title") };

const dateFmt = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZone: "Asia/Karachi",
});

const STATUS: Record<ProductImportStatus, { label: MessageKey; variant: "success" | "warning" | "destructive" | "secondary" }> = {
  pending: { label: "productImport.ui.status.pending", variant: "secondary" },
  processing: { label: "productImport.ui.status.processing", variant: "warning" },
  done: { label: "productImport.ui.status.done", variant: "success" },
  failed: { label: "productImport.ui.status.failed", variant: "destructive" },
};

const ERRORS_SHOWN = 50;

function StatusBadge({ status }: { status: ProductImportStatus }) {
  const s = STATUS[status];
  return (
    <Badge variant={s.variant} className="gap-1">
      {status === "processing" || status === "pending" ? <LoaderCircle aria-hidden className="size-3 animate-spin" /> : null}
      {t(s.label)}
    </Badge>
  );
}

const finished = (i: ProductImportSummary) => i.status === "done";
const count = (i: ProductImportSummary, n: number) => (finished(i) ? n : "—");

function ImportAction({ item }: { item: ProductImportSummary }) {
  if (item.status === "failed") return <span className="text-xs text-destructive">{item.failureMessage}</span>;
  if (item.status === "done" && item.errorCount > 0) {
    return (
      <a
        href={`/api/admin/products/imports/${item.id}/errors.csv`}
        download
        className="inline-flex min-h-11 items-center text-sm font-semibold text-brand underline-offset-4 hover:underline lg:min-h-0"
      >
        {t("productImport.ui.errorReport")}
      </a>
    );
  }
  return <span className="text-muted-foreground">—</span>;
}

const th = "h-11 px-4 text-xs font-semibold text-muted-foreground";
const td = "px-4 py-3 align-middle";
const num = "text-right tabular-nums";

// FR-A2.5: bulk add/update products from CSV, matched by SKU; the import runs in the
// background (products.import job). Built from the Stitch screen "Admin Import Products (CSV)".
export default async function ProductImportPage() {
  const staff = await requireStaffPage();
  if (!can(staff, "catalog.import")) return <NoAccess />;
  const db = getDb();
  const imports = listProductImports(db, 10);
  const running = imports.some((i) => i.status === "pending" || i.status === "processing");
  const lastDone = imports.find(finished);
  const lastErrors = lastDone && lastDone.errorCount > 0 ? getProductImport(db, lastDone.id) : null;

  return (
    <>
      <ImportAutoRefresh active={running} />
      <BackBar href="/admin/products" label={t("productImport.ui.back")} />
      <PageHeader
        title={t("productImport.ui.title")}
        description={<p className="max-w-2xl">{t("productImport.ui.subtitle")}</p>}
        action={
          <>
            <Button asChild variant="outline" className="h-11 bg-surface-lowest lg:h-10">
              <a href="/api/admin/products/import/template.csv" download data-testid="download-template">
                <Download aria-hidden />
                {t("productImport.ui.template")}
              </a>
            </Button>
            <Button asChild variant="outline" className="h-11 bg-surface-lowest lg:h-10">
              <a href="/api/admin/products/export.csv" download data-testid="export-products">
                {t("productImport.ui.exportAll")}
              </a>
            </Button>
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-6">
        <section className="rounded-xl bg-card p-4 shadow-card sm:p-6" aria-labelledby="upload-title">
          <h2 id="upload-title" className="mb-4 text-base font-semibold">
            {t("productImport.ui.uploadTitle")}
          </h2>
          <ProductImportUpload />
        </section>
        <aside className="rounded-xl bg-card p-4 shadow-card sm:p-6" aria-labelledby="how-title">
          <h2 id="how-title" className="mb-4 text-base font-semibold">
            {t("productImport.ui.howTitle")}
          </h2>
          <ul className="flex list-disc flex-col gap-2.5 pl-5 text-sm text-muted-foreground marker:text-foreground/40">
            <li>{t("productImport.ui.how1")}</li>
            <li>
              {t("productImport.ui.how2Before")} <code className="rounded bg-surface-mid px-1 py-0.5 font-mono text-xs text-foreground">product_slug</code>{" "}
              {t("productImport.ui.how2After")}
            </li>
            <li>{t("productImport.ui.how3")}</li>
            <li>{t("productImport.ui.how4", { example: "2499" })}</li>
            <li>{t("productImport.ui.how5")}</li>
            <li>{t("productImport.ui.how6")}</li>
            <li>{t("productImport.ui.how7")}</li>
          </ul>
        </aside>
      </div>

      <section className="mt-6 overflow-hidden rounded-xl bg-card shadow-card" aria-labelledby="recent-title" data-testid="recent-imports">
        <header className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-4 pb-3 sm:px-6">
          <h2 id="recent-title" className="text-base font-semibold">
            {t("productImport.ui.recent")}
          </h2>
          {imports.length ? <p className="text-xs text-muted-foreground">{t("productImport.ui.countsNote")}</p> : null}
        </header>
        {imports.length === 0 ? (
          <p className="px-4 pb-6 text-sm text-muted-foreground sm:px-6">{t("productImport.ui.noImports")}</p>
        ) : (
          <>
            <div className="hidden lg:block">
              <table className="w-full text-sm">
                <thead className="bg-surface">
                  <tr>
                    <th scope="col" className={cn(th, "text-left")}>{t("productImport.ui.col.file")}</th>
                    <th scope="col" className={cn(th, "text-left")}>{t("productImport.ui.col.by")}</th>
                    <th scope="col" className={cn(th, "text-left")}>{t("productImport.ui.col.date")}</th>
                    <th scope="col" className={cn(th, "text-left")}>{t("productImport.ui.col.status")}</th>
                    <th scope="col" className={cn(th, num)}>{t("productImport.ui.col.created")}</th>
                    <th scope="col" className={cn(th, num)}>{t("productImport.ui.col.updated")}</th>
                    <th scope="col" className={cn(th, num)}>{t("productImport.ui.col.unchanged")}</th>
                    <th scope="col" className={cn(th, num)}>{t("productImport.ui.col.errors")}</th>
                    <th scope="col" className={cn(th, "text-right")}>{t("productImport.ui.col.action")}</th>
                  </tr>
                </thead>
                <tbody>
                  {imports.map((i) => (
                    <tr key={i.id} className="border-t border-border/60" data-testid={`import-row-${i.id}`}>
                      <th scope="row" className={cn(td, "max-w-56 text-left font-medium break-words")}>{i.fileName}</th>
                      <td className={cn(td, "text-muted-foreground")}>{i.createdByName}</td>
                      <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>{dateFmt.format(i.createdAt)}</td>
                      <td className={td}>
                        <StatusBadge status={i.status} />
                      </td>
                      <td className={cn(td, num)}>{count(i, i.created)}</td>
                      <td className={cn(td, num)}>{count(i, i.updated)}</td>
                      <td className={cn(td, num)}>{count(i, i.unchanged)}</td>
                      <td className={cn(td, num, finished(i) && i.errorCount > 0 && "font-semibold text-destructive")}>{count(i, i.errorCount)}</td>
                      <td className={cn(td, "max-w-52 text-right")}>
                        <ImportAction item={i} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="flex flex-col lg:hidden">
              {imports.map((i) => (
                <li key={i.id} className="flex flex-col gap-2 border-t border-border/60 px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium break-words">{i.fileName}</p>
                      <p className="text-xs text-muted-foreground">
                        {i.createdByName} · {dateFmt.format(i.createdAt)}
                      </p>
                    </div>
                    <StatusBadge status={i.status} />
                  </div>
                  {finished(i) ? (
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {t("productImport.ui.col.created")} {i.created} · {t("productImport.ui.col.updated")} {i.updated} · {t("productImport.ui.col.unchanged")} {i.unchanged} ·{" "}
                      <span className={cn(i.errorCount > 0 && "font-semibold text-destructive")}>
                        {t("productImport.ui.col.errors")} {i.errorCount}
                      </span>
                    </p>
                  ) : null}
                  <div>
                    <ImportAction item={i} />
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {lastErrors ? (
        <details open className="group mt-6 overflow-hidden rounded-xl bg-card shadow-card" data-testid="last-errors">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 sm:px-6">
            <span className="flex items-center gap-2 text-base font-semibold">
              {t("productImport.ui.lastErrors")}
              <Badge variant="destructive" className="tabular-nums">
                {lastErrors.errorCount}
              </Badge>
            </span>
            <ChevronDown aria-hidden className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <div className="hidden lg:block">
            <table className="w-full text-sm">
              <thead className="bg-surface">
                <tr>
                  <th scope="col" className={cn(th, "w-28 text-left")}>{t("productImport.ui.col.row")}</th>
                  <th scope="col" className={cn(th, "w-56 text-left")}>{t("productImport.ui.col.sku")}</th>
                  <th scope="col" className={cn(th, "text-left")}>{t("productImport.ui.col.problem")}</th>
                </tr>
              </thead>
              <tbody>
                {lastErrors.errors.slice(0, ERRORS_SHOWN).map((e) => (
                  <tr key={`${e.row}-${e.sku}`} className="border-t border-border/60">
                    <td className={cn(td, "font-medium")}>{t("productImport.ui.rowLabel", { row: e.row })}</td>
                    <td className={cn(td, "font-mono text-xs")}>{e.sku || <em className="font-sans text-muted-foreground">{t("productImport.ui.emptySku")}</em>}</td>
                    <td className={td}>{e.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="flex flex-col lg:hidden">
            {lastErrors.errors.slice(0, ERRORS_SHOWN).map((e) => (
              <li key={`${e.row}-${e.sku}`} className="border-t border-border/60 px-4 py-3 text-sm">
                <p className="font-medium">
                  {t("productImport.ui.rowLabel", { row: e.row })} · <span className="font-mono text-xs">{e.sku || t("productImport.ui.emptySku")}</span>
                </p>
                <p className="text-muted-foreground">{e.message}</p>
              </li>
            ))}
          </ul>
          {lastErrors.errorCount > ERRORS_SHOWN ? (
            <p className="border-t border-border/60 px-4 py-3 text-xs text-muted-foreground sm:px-6">
              {t("productImport.ui.moreErrors", { shown: ERRORS_SHOWN, total: lastErrors.errorCount })}
            </p>
          ) : null}
        </details>
      ) : null}
    </>
  );
}

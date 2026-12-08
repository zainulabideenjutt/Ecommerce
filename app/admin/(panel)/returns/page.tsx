import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, NoAccess } from "@/components/admin/admin-shell";
import { Pager } from "@/components/admin/pager";
import { ReturnList, ReturnSearch, ReturnTabs } from "@/components/admin/returns/return-parts";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listAdminReturns } from "@/server/services/returns";
import { adminReturnListQuerySchema } from "@/shared/returns";

export const metadata: Metadata = { title: "Returns" };

// FR-R.4, FR-R.5: return and exchange requests, newest first, by status (Stitch "Admin Returns").
export default async function ReturnsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const staff = await requireStaffPage();
  if (!can(staff, "returns.manage", "returns.refund")) return <NoAccess />;
  const raw = await searchParams;
  const parsed = adminReturnListQuerySchema.safeParse({ tab: raw.tab, q: raw.q || undefined, page: raw.page });
  const query = parsed.success ? parsed.data : adminReturnListQuerySchema.parse({});
  const { rows, total, page, pageSize, counts, windowDays } = listAdminReturns(getDb(), query);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => {
    const sp = new URLSearchParams();
    if (query.tab !== "requested") sp.set("tab", query.tab);
    if (query.q) sp.set("q", query.q);
    if (p > 1) sp.set("page", String(p));
    const s = sp.toString();
    return `/admin/returns${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <PageHeader
        title={t("returns.ui.title")}
        description={t("returns.ui.subtitle")}
        action={
          <p className="text-sm text-muted-foreground" data-testid="return-window">
            {t("returns.ui.window")} <span className="font-semibold text-foreground">{t("returns.ui.windowDays", { days: windowDays })}</span>
            {staff.role === "admin" ? (
              <>
                {" · "}
                <Link href="/admin/settings/delivery" className="font-medium text-brand underline underline-offset-4">
                  {t("returns.ui.change")}
                </Link>
              </>
            ) : null}
          </p>
        }
      />
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <ReturnTabs current={query.tab} counts={counts} q={query.q} />
        <ReturnSearch tab={query.tab} q={query.q} />
      </div>
      <ReturnList rows={rows} total={total} page={page} pageSize={pageSize} />
      <Pager
        label={t("returns.ui.pages")}
        page={page}
        pages={pages}
        prev={page > 1 ? href(page - 1) : undefined}
        next={page < pages ? href(page + 1) : undefined}
      />
    </>
  );
}

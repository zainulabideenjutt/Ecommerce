import Link from "next/link";
import { Pager } from "@/components/admin/pager";
import { SearchForm } from "@/components/search-form";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { getDb } from "@/server/db/client";
import { listAdminCoupons } from "@/server/services/admin-coupons";
import { adminCouponListQuerySchema, COUPON_STATUSES, type CouponStatus } from "@/shared/coupons";
import { buildCouponsListHref, COUPON_COPY, couponListPath } from "./coupon-helpers";
import { CouponsList } from "./coupons-list";

const STATUS_TABS: Array<{ value: CouponStatus | undefined; label: string }> = [
  { value: undefined, label: COUPON_COPY.statusAll },
  ...COUPON_STATUSES.map((status) => ({ value: status, label: t(`admin.coupons.status.${status}`) })),
];

/**
 * Search, status filter, list and pager (FR-A5.1). Shown on /admin/coupons and on the
 * Coupons tab in Settings; the callers check permission first.
 */
export function CouponsPanel({ searchParams, from }: { searchParams: Record<string, string | undefined>; from?: "settings" }) {
  const base = couponListPath(from);
  const parsed = adminCouponListQuerySchema.safeParse({
    q: searchParams.q?.trim() || undefined,
    status: searchParams.status || undefined,
    page: searchParams.page,
  });
  const query = parsed.success ? parsed.data : adminCouponListQuerySchema.parse({});
  const { coupons, total, page, pageSize } = listAdminCoupons(getDb(), query);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (params: { status?: CouponStatus; page?: number }) => buildCouponsListHref({ q: query.q, ...params }, base);

  return (
    <>
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <SearchForm
          action={base}
          label={t("admin.coupons.field.code")}
          placeholder="Search code (e.g. WINTER15)"
          defaultValue={query.q}
          className="w-full lg:max-w-sm"
        />
        <nav
          aria-label={COUPON_COPY.filterStatusLabel}
          className="inline-flex w-fit max-w-full shrink-0 overflow-x-auto rounded-lg bg-muted p-[3px]"
        >
          {STATUS_TABS.map((tab) => {
            const active = query.status === tab.value;
            return (
              <Link
                key={tab.label}
                href={href({ status: tab.value })}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 shrink-0 items-center rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors lg:min-h-8",
                  active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>
      </div>

      <CouponsList coupons={coupons} fromSettings={from === "settings"} />

      <Pager
        label={COUPON_COPY.pagesLabel}
        page={page}
        pages={pages}
        prev={page > 1 ? href({ status: query.status, page: page - 1 }) : undefined}
        next={page < pages ? href({ status: query.status, page: page + 1 }) : undefined}
      />
    </>
  );
}

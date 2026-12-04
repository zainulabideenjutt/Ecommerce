import type { Metadata } from "next";
import Plus from "lucide-react/icons/plus";
import Link from "next/link";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { buildCouponsListHref, COUPON_COPY } from "@/components/admin/coupons/coupon-helpers";
import { CouponsList } from "@/components/admin/coupons/coupons-list";
import { Pager } from "@/components/admin/pager";
import { SearchForm } from "@/components/search-form";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listAdminCoupons } from "@/server/services/admin-coupons";
import { adminCouponListQuerySchema, COUPON_STATUSES, type CouponStatus } from "@/shared/coupons";

export const metadata: Metadata = { title: t("admin.coupons.title") };

const STATUS_TABS: Array<{ value: CouponStatus | undefined; label: string }> = [
  { value: undefined, label: COUPON_COPY.statusAll },
  ...COUPON_STATUSES.map((status) => ({
    value: status,
    label: t(`admin.coupons.status.${status}`),
  })),
];

export default async function AdminCouponsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;

  const raw = await searchParams;
  const parsed = adminCouponListQuerySchema.safeParse({
    q: raw.q?.trim() || undefined,
    status: raw.status || undefined,
    page: raw.page,
  });
  const query = parsed.success ? parsed.data : adminCouponListQuerySchema.parse({});

  const { coupons, total, page, pageSize } = listAdminCoupons(getDb(), query);
  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <>
      <PageHeader
        title={t("admin.coupons.title")}
        description={t("admin.coupons.subtitle")}
        action={
          <Button asChild>
            <Link href="/admin/coupons/new">
              <Plus aria-hidden />
              {t("admin.coupons.new")}
            </Link>
          </Button>
        }
      />

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <SearchForm
          action="/admin/coupons"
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
                href={buildCouponsListHref({ q: query.q, status: tab.value })}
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

      <CouponsList coupons={coupons} />

      <Pager
        label={COUPON_COPY.pagesLabel}
        page={page}
        pages={pages}
        prev={page > 1 ? buildCouponsListHref({ q: query.q, status: query.status, page: page - 1 }) : undefined}
        next={page < pages ? buildCouponsListHref({ q: query.q, status: query.status, page: page + 1 }) : undefined}
      />
    </>
  );
}

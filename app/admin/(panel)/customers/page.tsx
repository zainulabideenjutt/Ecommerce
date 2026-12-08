import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import ArrowRight from "lucide-react/icons/arrow-right";
import ShieldBan from "lucide-react/icons/shield-ban";
import Link from "next/link";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { CustomersList } from "@/components/admin/customers/customers-list";
import { buildCustomersListHref, CUSTOMER_COPY } from "@/components/admin/customers/customer-helpers";
import { Pager } from "@/components/admin/pager";
import { SearchForm } from "@/components/search-form";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listAdminCustomers } from "@/server/services/admin-customers";
import { listBlacklist } from "@/server/services/blacklist";
import { adminCustomerListQuerySchema, type AdminCustomerSegment } from "@/shared/admin-customers";

export const metadata: Metadata = { title: t("admin.customers.title") };

const SEGMENT_TABS: Array<{ value: AdminCustomerSegment; label: string }> = [
  { value: "all", label: t("admin.customers.tab.all") },
  { value: "repeat", label: t("admin.customers.tab.repeat") },
  { value: "cod_blocked", label: t("admin.customers.tab.codBlocked") },
  { value: "banned", label: t("admin.customers.tab.banned") },
];

export default async function AdminCustomersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const staff = await requireStaffPage();
  if (!can(staff, "customers.view", "customers.edit")) return <NoAccess />;

  const raw = await searchParams;
  const parsed = adminCustomerListQuerySchema.safeParse({
    q: raw.q?.trim() || undefined,
    segment: raw.segment || undefined,
    page: raw.page,
  });
  const query = parsed.success ? parsed.data : adminCustomerListQuerySchema.parse({});

  const db = getDb();
  const { customers, total, page, pageSize } = listAdminCustomers(db, query);
  const blacklistCount = listBlacklist(db).entries.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <>
      <PageHeader
        title={t("admin.customers.title")}
        chip={total === 1 ? CUSTOMER_COPY.countOne : `${total} customers`}
        action={
          <Button variant="link" asChild className="min-h-11 px-0 font-semibold text-brand lg:min-h-0">
            <Link href="/admin/blacklist">
              <ShieldBan aria-hidden />
              <span>
                {t("admin.customers.blacklistLink")} ({blacklistCount})
              </span>
              <ArrowRight aria-hidden />
            </Link>
          </Button>
        }
      />

      <div className="mb-4 flex flex-col gap-3 rounded-xl bg-surface p-3 lg:flex-row lg:items-center lg:justify-between">
        <SearchForm
          action="/admin/customers"
          label={t("admin.customers.searchPlaceholder")}
          placeholder={t("admin.customers.searchPlaceholder")}
          defaultValue={query.q}
          className="w-full lg:max-w-sm [&_[data-slot=input-group]]:h-10 [&_[data-slot=input-group]]:bg-surface-lowest [&_[data-slot=input-group]]:shadow-card"
        />
        <nav aria-label={CUSTOMER_COPY.segmentFilterLabel} className="flex w-fit max-w-full shrink-0 gap-1 overflow-x-auto">
          {SEGMENT_TABS.map((tab) => {
            const active = query.segment === tab.value;
            return (
              <Link
                key={tab.value}
                href={buildCustomersListHref({ q: query.q, segment: tab.value })}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 shrink-0 items-center rounded-lg px-4 text-sm font-medium whitespace-nowrap transition-colors lg:min-h-9",
                  active ? "bg-primary-soft text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>
      </div>

      <CustomersList customers={customers} />

      <Pager
        label={CUSTOMER_COPY.pagesLabel}
        page={page}
        pages={pages}
        prev={page > 1 ? buildCustomersListHref({ q: query.q, segment: query.segment, page: page - 1 }) : undefined}
        next={page < pages ? buildCustomersListHref({ q: query.q, segment: query.segment, page: page + 1 }) : undefined}
      />
    </>
  );
}

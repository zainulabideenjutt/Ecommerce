import type { Metadata } from "next";
import Link from "next/link";
import Download from "lucide-react/icons/download";
import Plus from "lucide-react/icons/plus";
import Upload from "lucide-react/icons/upload";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { ProductsCategoryFilter, ProductsTable } from "@/components/admin/catalog/products-table";
import { Pager } from "@/components/admin/pager";
import { SearchForm } from "@/components/search-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listProducts } from "@/server/services/products";
import { listCategoryTree } from "@/server/services/taxonomy";
import { productListQuerySchema, PRODUCT_STATUSES } from "@/shared/catalog";

export const metadata: Metadata = { title: "Products" };

const statusTabs = [
  { value: undefined, label: "All" },
  ...PRODUCT_STATUSES.map((s) => ({ value: s, label: s[0]!.toUpperCase() + s.slice(1) })),
];

const stockTabClass = "inline-flex min-h-11 shrink-0 items-center rounded-md px-3 text-sm font-medium lg:min-h-8";

// FR-A2.1, FR-A2.3: every product, newest change first, searchable by name or SKU.
export default async function ProductsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  const raw = await searchParams;
  const parsed = productListQuerySchema.safeParse({
    q: raw.q || undefined,
    status: raw.status || undefined,
    categoryId: raw.categoryId || undefined,
    page: raw.page,
  });
  const query = parsed.success ? parsed.data : productListQuerySchema.parse({});
  const db = getDb();
  const [{ items, total, page, pageSize }, categories] = [listProducts(db, query), listCategoryTree(db)];
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (params: Record<string, string | number | undefined>) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries({
      q: query.q,
      status: query.status,
      categoryId: query.categoryId,
      ...params,
    })) {
      if (v !== undefined && v !== "" && !(k === "page" && Number(v) === 1)) sp.set(k, String(v));
    }
    const s = sp.toString();
    return `/admin/products${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <PageHeader
        title="Products"
        chip={`${total} ${total === 1 ? "product" : "products"}`}
        action={
          <>
            {/* CSV export/import arrive with the bulk tools phase. */}
            <Button type="button" variant="ghost" disabled className="bg-surface-lowest shadow-card">
              <Download aria-hidden />
              Export CSV
              <Badge variant="secondary">{t("common.soon")}</Badge>
            </Button>
            <Button type="button" variant="ghost" disabled className="bg-surface-lowest shadow-card">
              <Upload aria-hidden />
              Import CSV
              <Badge variant="secondary">{t("common.soon")}</Badge>
            </Button>
            <Button asChild>
              <Link href="/admin/products/new">
                <Plus />
                Add product
              </Link>
            </Button>
          </>
        }
      />
      <div className="mb-4 flex flex-col gap-3 rounded-xl bg-surface p-3 sm:p-4 xl:flex-row xl:flex-wrap xl:items-center">
        <div className="flex flex-1 flex-col gap-2.5 sm:flex-row sm:items-center">
          <SearchForm
            action="/admin/products"
            label="Search products"
            placeholder="Search by name or SKU"
            defaultValue={query.q}
            className="w-full sm:max-w-xs [&_[data-slot=input-group]]:h-10 [&_[data-slot=input-group]]:bg-surface-lowest [&_[data-slot=input-group]]:shadow-card"
          />
          <ProductsCategoryFilter
            categories={categories}
            activeCategoryId={query.categoryId}
            q={query.q}
            status={query.status}
          />
        </div>
        <nav aria-label="Filter by status" className="inline-flex w-fit max-w-full shrink-0 overflow-x-auto rounded-lg bg-surface-mid p-1">
          {statusTabs.map((tab) => {
            const active = query.status === tab.value;
            return (
              <Link
                key={tab.label}
                href={href({ status: tab.value, page: undefined })}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 shrink-0 items-center rounded-md px-3 text-sm font-medium transition-colors lg:min-h-8",
                  active ? "bg-surface-lowest text-foreground shadow-card" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>
        <nav aria-label="Filter by stock" className="inline-flex w-fit max-w-full shrink-0 overflow-x-auto rounded-lg bg-surface-mid p-1">
          <span aria-current="true" className={cn(stockTabClass, "bg-surface-lowest text-foreground shadow-card")}>
            All
          </span>
          <Link href="/admin/inventory" className={cn(stockTabClass, "text-muted-foreground hover:text-foreground")}>
            Low stock
          </Link>
          <span aria-disabled="true" title="Coming soon" className={cn(stockTabClass, "text-muted-foreground/60")}>
            Out of stock
          </span>
        </nav>
      </div>
      <ProductsTable items={items} query={query.q} />
      <Pager
        label="Product pages"
        page={page}
        pages={pages}
        prev={page > 1 ? href({ page: page - 1 }) : undefined}
        next={page < pages ? href({ page: page + 1 }) : undefined}
      />
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { ProductsTable } from "@/components/admin/catalog/products-table";
import Plus from "lucide-react/icons/plus";
import { Pager } from "@/components/admin/pager";
import { SearchForm } from "@/components/search-form";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listProducts } from "@/server/services/products";
import { productListQuerySchema, PRODUCT_STATUSES } from "@/shared/catalog";

export const metadata: Metadata = { title: "Products" };

const statusTabs = [{ value: undefined, label: "All" }, ...PRODUCT_STATUSES.map((s) => ({ value: s, label: s[0]!.toUpperCase() + s.slice(1) }))];

// FR-A2.1, FR-A2.3: every product, newest change first, searchable by name or SKU.
export default async function ProductsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  const raw = await searchParams;
  const parsed = productListQuerySchema.safeParse({ q: raw.q || undefined, status: raw.status || undefined, page: raw.page });
  const query = parsed.success ? parsed.data : productListQuerySchema.parse({});
  const { items, total, page, pageSize } = listProducts(getDb(), query);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (params: Record<string, string | number | undefined>) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries({ q: query.q, status: query.status, ...params })) if (v !== undefined && v !== "" && !(k === "page" && Number(v) === 1)) sp.set(k, String(v));
    const s = sp.toString();
    return `/admin/products${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <PageHeader
        title="Products"
        description={`${total} ${total === 1 ? "product" : "products"}`}
        action={
          <Button asChild>
            <Link href="/admin/products/new">
              <Plus />
              Add product
            </Link>
          </Button>
        }
      />
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchForm action="/admin/products" label="Search products" placeholder="Search by name or SKU" defaultValue={query.q} className="w-full sm:max-w-sm" />
        <nav aria-label="Filter by status" className="inline-flex w-fit max-w-full shrink-0 overflow-x-auto rounded-lg bg-muted p-[3px]">
          {statusTabs.map((t) => {
            const active = query.status === t.value;
            return (
              <Link
                key={t.label}
                href={href({ status: t.value, page: undefined })}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-10 shrink-0 items-center rounded-md px-3 text-sm font-medium transition-colors lg:min-h-8",
                  active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t.label}
              </Link>
            );
          })}
        </nav>
      </div>
      <ProductsTable items={items} query={query.q} />
      <Pager label="Product pages" page={page} pages={pages} prev={page > 1 ? href({ page: page - 1 }) : undefined} next={page < pages ? href({ page: page + 1 }) : undefined} />
    </>
  );
}

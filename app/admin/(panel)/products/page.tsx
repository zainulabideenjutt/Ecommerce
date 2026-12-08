import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import Link from "next/link";
import Download from "lucide-react/icons/download";
import Plus from "lucide-react/icons/plus";
import Search from "lucide-react/icons/search";
import Upload from "lucide-react/icons/upload";
import X from "lucide-react/icons/x";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { ProductsCategoryFilter, ProductsTable } from "@/components/admin/catalog/products-table";
import { Pager } from "@/components/admin/pager";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listProducts } from "@/server/services/products";
import { listBrands, listCategoryTree, listTags } from "@/server/services/taxonomy";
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
  if (!can(staff, "catalog.products")) return <NoAccess />;
  const raw = await searchParams;
  const parsed = productListQuerySchema.safeParse({
    q: raw.q || undefined,
    status: raw.status || undefined,
    categoryId: raw.categoryId || undefined,
    brandId: raw.brandId || undefined,
    tagId: raw.tagId || undefined,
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
      brandId: query.brandId,
      tagId: query.tagId,
      ...params,
    })) {
      if (v !== undefined && v !== "" && !(k === "page" && Number(v) === 1)) sp.set(k, String(v));
    }
    const s = sp.toString();
    return `/admin/products${s ? `?${s}` : ""}`;
  };

  // Set by the product counts on the Brands and Tags pages; removable here.
  const brand = query.brandId ? listBrands(db).find((b) => b.id === query.brandId) : undefined;
  const tag = query.tagId ? listTags(db).find((x) => x.id === query.tagId) : undefined;
  const chips = [
    query.brandId
      ? {
          label: t("catalogList.productFilter.brand", { name: brand?.name ?? query.brandId }),
          remove: t("catalogList.productFilter.removeBrand", { name: brand?.name ?? query.brandId }),
          href: href({ brandId: undefined, page: undefined }),
        }
      : null,
    query.tagId
      ? {
          label: t("catalogList.productFilter.tag", { name: tag?.name ?? query.tagId }),
          remove: t("catalogList.productFilter.removeTag", { name: tag?.name ?? query.tagId }),
          href: href({ tagId: undefined, page: undefined }),
        }
      : null,
  ].filter((chip) => chip !== null);

  return (
    <>
      <PageHeader
        title="Products"
        chip={`${total} ${total === 1 ? "product" : "products"}`}
        action={
          <>
            {/* FR-A2.5: bulk export / import; FR-A8.3: needs "Import / export CSV". */}
            {can(staff, "catalog.import") ? (
              <>
                <Button asChild variant="ghost" className="bg-surface-lowest shadow-card">
                  <a href="/api/admin/products/export.csv" download data-testid="products-export">
                    <Download aria-hidden />
                    Export CSV
                  </a>
                </Button>
                <Button asChild variant="ghost" className="bg-surface-lowest shadow-card">
                  <Link href="/admin/products/import" data-testid="products-import">
                    <Upload aria-hidden />
                    Import CSV
                  </Link>
                </Button>
              </>
            ) : null}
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
          {/* A plain GET form (works before hydration) that keeps the brand / tag filter. */}
          <form action="/admin/products" method="get" role="search" className="w-full sm:max-w-xs">
            <InputGroup className="h-11 bg-surface-lowest shadow-card lg:h-10">
              <InputGroupAddon>
                <Search />
              </InputGroupAddon>
              <InputGroupInput type="search" name="q" aria-label="Search products" placeholder="Search by name or SKU" defaultValue={query.q} enterKeyHint="search" autoComplete="off" />
            </InputGroup>
            {query.brandId ? <input type="hidden" name="brandId" value={query.brandId} /> : null}
            {query.tagId ? <input type="hidden" name="tagId" value={query.tagId} /> : null}
          </form>
          <ProductsCategoryFilter
            categories={categories}
            activeCategoryId={query.categoryId}
            q={query.q}
            status={query.status}
            brandId={query.brandId}
            tagId={query.tagId}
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
      {chips.length > 0 ? (
        <div className="mb-4 flex flex-wrap gap-2">
          {chips.map((chip) => (
            <Link
              key={chip.label}
              href={chip.href}
              aria-label={chip.remove}
              className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-full bg-brand-container px-4 text-sm font-medium text-brand-container-foreground lg:min-h-8 lg:px-3"
            >
              <span className="truncate">{chip.label}</span>
              <X aria-hidden className="size-4 shrink-0" />
            </Link>
          ))}
        </div>
      ) : null}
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

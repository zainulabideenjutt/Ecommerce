"use client";

import ExternalLink from "lucide-react/icons/external-link";
import Plus from "lucide-react/icons/plus";
import SearchX from "lucide-react/icons/search-x";
import Tag from "lucide-react/icons/tag";
import Trash2 from "lucide-react/icons/trash-2";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { adminFetch } from "@/client/admin-api";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { t } from "@/i18n";
import type { BrandWithCount } from "@/server/services/taxonomy";
import { imageUrl } from "@/shared/images";
import { FilterSelect, ListSearch, ProductCountPill, SegmentedFilter } from "./list-controls";
import { useUrlFilters } from "./use-url-filters";

// FR-A2.6, FR-2.3: the brands as cards; adding and editing happen on their own pages.

const compare: Record<string, (a: BrandWithCount, b: BrandWithCount) => number> = {
  name: (a, b) => a.name.localeCompare(b.name),
  "name-desc": (a, b) => b.name.localeCompare(a.name),
  products: (a, b) => b.productCount - a.productCount || a.name.localeCompare(b.name),
  newest: (a, b) => Number(b.createdAt) - Number(a.createdAt) || b.id - a.id,
};

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join("");
}

function BrandCard({ brand, canViewProducts }: { brand: BrandWithCount; canViewProducts: boolean }) {
  const router = useRouter();
  const storeHref = `/shop?brand=${brand.slug}`;
  return (
    <li data-testid={`brand-card-${brand.slug}`} className="flex flex-col overflow-hidden rounded-xl bg-card shadow-card">
      <div className="flex h-32 items-center justify-center bg-surface p-4">
        {brand.logoPath ? (
          <img src={imageUrl(brand.logoPath, 320)} alt="" width={160} height={96} loading="lazy" className="max-h-full max-w-full object-contain" />
        ) : (
          <span aria-hidden className="flex size-12 items-center justify-center rounded-xl bg-surface-high text-sm font-semibold text-muted-foreground">
            {initials(brand.name)}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-4">
        <div className="flex items-start justify-between gap-2">
          <h2 className="min-w-0 font-semibold wrap-break-word">{brand.name}</h2>
          <ProductCountPill count={brand.productCount} href={canViewProducts ? `/admin/products?brandId=${brand.id}` : undefined} />
        </div>
        <p className="font-mono text-xs break-all text-muted-foreground">{storeHref}</p>
      </div>
      <div className="flex items-center gap-1 border-t px-2 py-1.5">
        <Button variant="ghost" size="sm" asChild className="mr-auto">
          <Link href={`/admin/brands/${brand.id}`} aria-label={t("catalogList.brands.editAria", { name: brand.name })}>
            {t("catalogList.brands.edit")}
          </Link>
        </Button>
        <Button variant="ghost" size="icon-sm" asChild>
          <a href={storeHref} target="_blank" rel="noopener" aria-label={t("catalogList.brands.viewAria", { name: brand.name })} title={t("catalogList.brands.view")}>
            <ExternalLink aria-hidden />
          </a>
        </Button>
        <ConfirmDialog
          trigger={
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t("catalogList.deleteAria", { name: brand.name })} className="text-muted-foreground hover:text-destructive">
              <Trash2 />
            </Button>
          }
          title={t("catalogList.deleteTitle", { name: brand.name })}
          description={t("catalogList.brands.deleteBody")}
          confirmLabel={t("catalogList.brands.delete")}
          pendingLabel={t("catalogList.deleting")}
          danger
          onConfirm={async () => {
            await adminFetch(`/brands/${brand.id}`, { method: "DELETE" });
            toast.success(t("catalogList.deleted", { name: brand.name }));
            router.refresh();
          }}
        />
      </div>
    </li>
  );
}

export function BrandManager({ brands, canViewProducts }: { brands: BrandWithCount[]; canViewProducts: boolean }) {
  const { values, set, reset } = useUrlFilters({ q: "", show: "all", sort: "name" });
  const q = values.q.trim().toLowerCase();
  const filtered = brands
    .filter((b) => (values.show === "with" ? b.productCount > 0 : values.show === "without" ? b.productCount === 0 : true))
    .filter((b) => !q || b.name.toLowerCase().includes(q) || b.slug.includes(q))
    .sort(compare[values.sort] ?? compare.name);

  if (brands.length === 0) {
    return (
      <Empty className="bg-surface">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Tag />
          </EmptyMedia>
          <EmptyTitle>{t("catalogList.brands.emptyTitle")}</EmptyTitle>
          <EmptyDescription>{t("catalogList.brands.emptyBody")}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild>
            <Link href="/admin/brands/new">
              <Plus />
              {t("catalogList.brands.addFirst")}
            </Link>
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <ListSearch label={t("catalogList.brands.search")} value={values.q} onChange={(v) => set({ q: v })} className="sm:w-72" />
        <SegmentedFilter
          label={t("catalogList.brands.show")}
          value={values.show}
          onChange={(v) => set({ show: v })}
          options={[
            { value: "all", label: t("catalogList.all") },
            { value: "with", label: t("catalogList.brands.with") },
            { value: "without", label: t("catalogList.brands.without") },
          ]}
        />
        <FilterSelect
          label={t("catalogList.sort")}
          value={values.sort in compare ? values.sort : "name"}
          onChange={(v) => set({ sort: v })}
          className="sm:ml-auto sm:w-44"
          options={[
            { value: "name", label: t("catalogList.sortNameAsc") },
            { value: "name-desc", label: t("catalogList.sortNameDesc") },
            { value: "products", label: t("catalogList.sortProducts") },
            { value: "newest", label: t("catalogList.sortNewest") },
          ]}
        />
      </div>
      {filtered.length === 0 ? (
        <Empty className="bg-surface">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <SearchX />
            </EmptyMedia>
            <EmptyTitle>{t("catalogList.brands.noMatchTitle")}</EmptyTitle>
            <EmptyDescription>{t("catalogList.noMatchBody")}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button type="button" variant="outline" onClick={reset}>
              {t("catalogList.clear")}
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4" aria-label={t("catalogList.brands.listLabel")}>
          {filtered.map((brand) => (
            <BrandCard key={brand.id} brand={brand} canViewProducts={canViewProducts} />
          ))}
        </ul>
      )}
    </div>
  );
}

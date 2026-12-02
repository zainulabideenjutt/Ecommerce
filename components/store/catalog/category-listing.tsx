"use client";

import * as React from "react";
import Link from "next/link";
import LoaderCircle from "lucide-react/icons/loader-circle";
import Package from "lucide-react/icons/package";
import SlidersHorizontal from "lucide-react/icons/sliders-horizontal";
import X from "lucide-react/icons/x";
import { ProductCard } from "@/components/store/product-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { t, type MessageKey } from "@/i18n";
import { cn } from "@/lib/utils";
import { formatPKR } from "@/shared/money";
import {
  PRODUCT_SORT_OPTIONS,
  type ProductSortOption,
  type StorefrontCategoryDetail,
  type StorefrontFacets,
  type StorefrontProductListResult,
} from "@/shared/storefront";
import { FilterPanel, type ActiveCatalogFilters } from "./filter-panel";

export interface CategoryListingInitialParams extends ActiveCatalogFilters {
  sort: ProductSortOption;
}

export interface CategoryListingProps {
  category: StorefrontCategoryDetail;
  initialList: StorefrontProductListResult;
  initialFacets: StorefrontFacets;
  initialParams: CategoryListingInitialParams;
}

const sortLabelKeys: Record<ProductSortOption, MessageKey> = {
  newest: "catalog.sort.newest",
  price_asc: "catalog.sort.price_asc",
  price_desc: "catalog.sort.price_desc",
  best_selling: "catalog.sort.best_selling",
};

function toggleSlug(list: string[], slug: string): string[] {
  return list.includes(slug) ? list.filter((s) => s !== slug) : [...list, slug];
}

function buildApiSearchParams(
  categorySlug: string,
  filters: ActiveCatalogFilters,
  sort: ProductSortOption,
  page?: number,
  limit?: number,
): URLSearchParams {
  const params = new URLSearchParams();
  params.set("category", categorySlug);
  if (filters.brand.length > 0) params.set("brand", filters.brand.join(","));
  if (filters.size.length > 0) params.set("size", filters.size.join(","));
  if (filters.color.length > 0) params.set("color", filters.color.join(","));
  if (filters.min !== undefined) params.set("min", String(filters.min));
  if (filters.max !== undefined) params.set("max", String(filters.max));
  if (filters.inStock) params.set("inStock", "true");
  if (page !== undefined) {
    params.set("sort", sort);
    params.set("page", String(page));
    if (limit !== undefined) params.set("limit", String(limit));
  }
  return params;
}

function buildBrowserUrl(
  categorySlug: string,
  filters: ActiveCatalogFilters,
  sort: ProductSortOption,
): string {
  const params = new URLSearchParams();
  if (filters.brand.length > 0) params.set("brand", filters.brand.join(","));
  if (filters.size.length > 0) params.set("size", filters.size.join(","));
  if (filters.color.length > 0) params.set("color", filters.color.join(","));
  if (filters.min !== undefined) params.set("min", String(filters.min));
  if (filters.max !== undefined) params.set("max", String(filters.max));
  if (filters.inStock) params.set("inStock", "true");
  if (sort !== "newest") params.set("sort", sort);
  const qs = params.toString();
  return qs ? `/${categorySlug}?${qs}` : `/${categorySlug}`;
}

function countActiveFilters(filters: ActiveCatalogFilters): number {
  return (
    filters.brand.length +
    filters.size.length +
    filters.color.length +
    (filters.min !== undefined || filters.max !== undefined ? 1 : 0) +
    (filters.inStock ? 1 : 0)
  );
}

export function CategoryListing({
  category,
  initialList,
  initialFacets,
  initialParams,
}: CategoryListingProps) {
  const [list, setList] = React.useState<StorefrontProductListResult>(initialList);
  const [facets, setFacets] = React.useState<StorefrontFacets>(initialFacets);
  const [filters, setFilters] = React.useState<ActiveCatalogFilters>({
    brand: initialParams.brand,
    size: initialParams.size,
    color: initialParams.color,
    min: initialParams.min,
    max: initialParams.max,
    inStock: initialParams.inStock,
  });
  const [sort, setSort] = React.useState<ProductSortOption>(initialParams.sort);
  const [isUpdating, setIsUpdating] = React.useState(false);
  const [isLoadingMore, setIsLoadingMore] = React.useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = React.useState(false);
  const [tabletSidebarOpen, setTabletSidebarOpen] = React.useState(false);

  const abortRef = React.useRef<AbortController | null>(null);
  const prevCategorySlugRef = React.useRef(category.slug);

  // Sync state when navigating between categories.
  React.useEffect(() => {
    if (prevCategorySlugRef.current === category.slug) return;
    prevCategorySlugRef.current = category.slug;
    setList(initialList);
    setFacets(initialFacets);
    setFilters({
      brand: initialParams.brand,
      size: initialParams.size,
      color: initialParams.color,
      min: initialParams.min,
      max: initialParams.max,
      inStock: initialParams.inStock,
    });
    setSort(initialParams.sort);
    setIsUpdating(false);
    setIsLoadingMore(false);
  }, [category.slug, initialList, initialFacets, initialParams]);

  React.useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const activeFilterCount = countActiveFilters(filters);
  const hasActiveFilters = activeFilterCount > 0;

  const fetchUpdatedListing = React.useCallback(
    async (nextFilters: ActiveCatalogFilters, nextSort: ProductSortOption) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setFilters(nextFilters);
      setSort(nextSort);
      setIsUpdating(true);

      if (typeof window !== "undefined") {
        window.history.replaceState(
          null,
          "",
          buildBrowserUrl(category.slug, nextFilters, nextSort),
        );
      }

      try {
        const productsQs = buildApiSearchParams(
          category.slug,
          nextFilters,
          nextSort,
          1,
          list.limit,
        ).toString();
        const facetsQs = buildApiSearchParams(category.slug, nextFilters, nextSort).toString();

        const [productsRes, facetsRes] = await Promise.all([
          fetch(`/api/products?${productsQs}`, { signal: controller.signal }),
          fetch(`/api/products/facets?${facetsQs}`, { signal: controller.signal }),
        ]);

        if (!productsRes.ok || !facetsRes.ok) {
          throw new Error("Failed to refresh products");
        }

        const [nextList, nextFacets] = (await Promise.all([
          productsRes.json(),
          facetsRes.json(),
        ])) as [StorefrontProductListResult, StorefrontFacets];

        if (!controller.signal.aborted) {
          setList(nextList);
          setFacets(nextFacets);
        }
      } catch (error) {
        if ((error as Error)?.name !== "AbortError") {
          // Keep current view intact if a transient network error happens.
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsUpdating(false);
        }
      }
    },
    [category.slug, list.limit],
  );

  const handleLoadMore = async () => {
    if (isLoadingMore || !list.hasMore) return;
    setIsLoadingMore(true);
    try {
      const nextPage = list.page + 1;
      const qs = buildApiSearchParams(
        category.slug,
        filters,
        sort,
        nextPage,
        list.limit,
      ).toString();
      const res = await fetch(`/api/products?${qs}`);
      if (!res.ok) throw new Error("Failed to load more products");
      const pageData = (await res.json()) as StorefrontProductListResult;
      setList((prev) => {
        const existingIds = new Set(prev.items.map((p) => p.id));
        const appended = pageData.items.filter((p) => !existingIds.has(p.id));
        return {
          ...pageData,
          items: [...prev.items, ...appended],
        };
      });
    } catch {
      // Ignore transient error; user can retry Load more.
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleToggleBrand = (slug: string) => {
    void fetchUpdatedListing({ ...filters, brand: toggleSlug(filters.brand, slug) }, sort);
  };

  const handleToggleSize = (slug: string) => {
    void fetchUpdatedListing({ ...filters, size: toggleSlug(filters.size, slug) }, sort);
  };

  const handleToggleColor = (slug: string) => {
    void fetchUpdatedListing({ ...filters, color: toggleSlug(filters.color, slug) }, sort);
  };

  const handleApplyPrice = (minPaisa?: number, maxPaisa?: number) => {
    void fetchUpdatedListing({ ...filters, min: minPaisa, max: maxPaisa }, sort);
  };

  const handleToggleInStock = (checked: boolean) => {
    void fetchUpdatedListing({ ...filters, inStock: checked }, sort);
  };

  const handleClearAll = () => {
    void fetchUpdatedListing(
      { brand: [], size: [], color: [], min: undefined, max: undefined, inStock: false },
      sort,
    );
  };

  const handleSortChange = (value: string) => {
    const nextSort = value as ProductSortOption;
    void fetchUpdatedListing(filters, nextSort);
  };

  // Build removable active filter pills.
  const brandLabels = new Map(facets.brands.map((b) => [b.slug, b.label]));
  const sizeLabels = new Map(facets.sizes.map((s) => [s.slug, s.label]));
  const colorLabels = new Map(facets.colors.map((c) => [c.slug, c.label]));

  const activePills: Array<{ key: string; label: string; onRemove: () => void }> = [];
  for (const slug of filters.brand) {
    const label = brandLabels.get(slug) ?? slug;
    activePills.push({
      key: `brand:${slug}`,
      label: `${t("catalog.filter.brand")}: ${label}`,
      onRemove: () => handleToggleBrand(slug),
    });
  }
  for (const slug of filters.size) {
    const label = sizeLabels.get(slug) ?? slug;
    activePills.push({
      key: `size:${slug}`,
      label: `${t("catalog.filter.size")}: ${label}`,
      onRemove: () => handleToggleSize(slug),
    });
  }
  for (const slug of filters.color) {
    const label = colorLabels.get(slug) ?? slug;
    activePills.push({
      key: `color:${slug}`,
      label: `${t("catalog.filter.color")}: ${label}`,
      onRemove: () => handleToggleColor(slug),
    });
  }
  if (filters.min !== undefined || filters.max !== undefined) {
    const priceLabel =
      filters.min !== undefined && filters.max !== undefined
        ? `${formatPKR(filters.min)} – ${formatPKR(filters.max)}`
        : filters.min !== undefined
          ? `${formatPKR(filters.min)}+`
          : `≤ ${formatPKR(filters.max!)}`;
    activePills.push({
      key: "price",
      label: priceLabel,
      onRemove: () => handleApplyPrice(undefined, undefined),
    });
  }
  if (filters.inStock) {
    activePills.push({
      key: "inStock",
      label: t("catalog.filter.inStockOnly"),
      onRemove: () => handleToggleInStock(false),
    });
  }

  const totalLabel =
    list.total === 1
      ? t("catalog.countOne")
      : t("catalog.countMany", { count: list.total });

  const filterPanelSharedProps = {
    facets,
    filters,
    hasActiveFilters,
    disabled: isUpdating,
    onToggleBrand: handleToggleBrand,
    onToggleSize: handleToggleSize,
    onToggleColor: handleToggleColor,
    onApplyPrice: handleApplyPrice,
    onToggleInStock: handleToggleInStock,
    onClearAll: handleClearAll,
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Sub-category navigation chips (FR-2.1) */}
      {category.children.length > 0 ? (
        <nav aria-label={t("catalog.filter.subcategories")} className="flex flex-wrap gap-2">
          <Link
            href={`/${category.slug}`}
            aria-current="page"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-primary bg-primary px-4 text-sm font-medium text-primary-foreground lg:min-h-9"
          >
            <span>{t("nav.viewAllCategory", { name: category.name })}</span>
          </Link>
          {category.children.map((child) => (
            <Link
              key={child.id}
              href={`/${child.slug}`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-muted lg:min-h-9"
            >
              <span>{child.name}</span>
              <span className="text-xs font-normal text-muted-foreground tabular-nums">
                ({child.productCount})
              </span>
            </Link>
          ))}
        </nav>
      ) : null}

      {/* Toolbar: filter trigger + result count + sort dropdown */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-y py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Mobile (< 640px): bottom-sheet filter trigger */}
          <Sheet open={mobileSheetOpen} onOpenChange={setMobileSheetOpen}>
            <SheetTrigger asChild>
              <Button type="button" variant="outline" className="sm:hidden">
                <SlidersHorizontal aria-hidden className="size-4" />
                {hasActiveFilters
                  ? t("catalog.filtersActive", { count: activeFilterCount })
                  : t("catalog.filters")}
              </Button>
            </SheetTrigger>
            <SheetContent
              side="bottom"
              className="flex max-h-[85dvh] flex-col gap-0 rounded-t-2xl p-0"
            >
              <SheetHeader className="border-b px-4 py-3.5 text-left">
                <SheetTitle>
                  {hasActiveFilters
                    ? t("catalog.filtersActive", { count: activeFilterCount })
                    : t("catalog.filters")}
                </SheetTitle>
              </SheetHeader>
              <div className="flex-1 overflow-y-auto px-4 py-4">
                <FilterPanel idPrefix="mobile" {...filterPanelSharedProps} />
              </div>
              <SheetFooter className="border-t bg-background px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <Button
                  type="button"
                  size="lg"
                  className="w-full"
                  onClick={() => setMobileSheetOpen(false)}
                >
                  {t("catalog.applyFilters")} ({list.total})
                </Button>
              </SheetFooter>
            </SheetContent>
          </Sheet>

          {/* Tablet (640px–1023px): collapsible filter sidebar toggle */}
          <Button
            type="button"
            variant="outline"
            onClick={() => setTabletSidebarOpen((prev) => !prev)}
            aria-expanded={tabletSidebarOpen}
            className="hidden sm:inline-flex lg:hidden"
          >
            <SlidersHorizontal aria-hidden className="size-4" />
            {tabletSidebarOpen ? t("catalog.filterHide") : t("catalog.filterToggle")}
            {hasActiveFilters ? (
              <Badge variant="brand" className="ml-0.5 tabular-nums">
                {activeFilterCount}
              </Badge>
            ) : null}
          </Button>

          <p className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
            {totalLabel}
          </p>
          {isUpdating ? (
            <LoaderCircle aria-hidden className="size-4 animate-spin text-muted-foreground" />
          ) : null}
        </div>

        {/* Sort selector (FR-2.4) */}
        <div className="flex items-center gap-2">
          <span className="hidden text-sm text-muted-foreground sm:inline">
            {t("catalog.sort.label")}
          </span>
          <Select value={sort} onValueChange={handleSortChange} disabled={isUpdating}>
            <SelectTrigger
              aria-label={t("catalog.sort.label")}
              className="min-w-[11.5rem]"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {PRODUCT_SORT_OPTIONS.map((option) => (
                <SelectItem key={option} value={option}>
                  {t(sortLabelKeys[option])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Removable active filter pills */}
      {activePills.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          {activePills.map((pill) => (
            <button
              key={pill.key}
              type="button"
              onClick={pill.onRemove}
              disabled={isUpdating}
              aria-label={t("catalog.removeFilter", { label: pill.label })}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-primary/30 bg-brand-soft px-3 text-xs font-medium text-brand-soft-foreground transition-colors hover:bg-brand-soft/80 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 lg:min-h-8"
            >
              <span>{pill.label}</span>
              <X aria-hidden className="size-3.5" />
            </button>
          ))}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleClearAll}
            disabled={isUpdating}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            {t("catalog.clearFilters")}
          </Button>
        </div>
      ) : null}

      {/* Main layout: Desktop sidebar + Tablet collapsible sidebar + Product grid */}
      <div className="flex items-start gap-6 lg:gap-8">
        {/* Desktop (>= 1024px): always-visible left sidebar */}
        <aside
          aria-label={t("catalog.filters")}
          className="hidden w-64 shrink-0 rounded-xl border bg-card p-4 lg:block"
        >
          <FilterPanel idPrefix="desktop" {...filterPanelSharedProps} />
        </aside>

        {/* Tablet (640px–1023px): collapsible left sidebar */}
        {tabletSidebarOpen ? (
          <aside
            aria-label={t("catalog.filters")}
            className="hidden w-60 shrink-0 rounded-xl border bg-card p-4 sm:block lg:hidden"
          >
            <FilterPanel idPrefix="tablet" {...filterPanelSharedProps} />
          </aside>
        ) : null}

        {/* Product grid & pagination */}
        <div
          className={cn(
            "min-w-0 flex-1 transition-opacity duration-150",
            isUpdating && "opacity-60",
          )}
          aria-busy={isUpdating}
        >
          {list.items.length === 0 ? (
            <Empty className="border py-14">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Package aria-hidden />
                </EmptyMedia>
                <EmptyTitle>
                  {hasActiveFilters
                    ? t("catalog.empty.title")
                    : t("catalog.empty.categoryTitle")}
                </EmptyTitle>
                <EmptyDescription>
                  {hasActiveFilters
                    ? t("catalog.empty.body")
                    : t("catalog.empty.categoryBody")}
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                {hasActiveFilters ? (
                  <Button type="button" variant="outline" onClick={handleClearAll}>
                    {t("catalog.clearFilters")}
                  </Button>
                ) : (
                  <Button asChild variant="outline">
                    <Link href="/">{t("catalog.empty.backHome")}</Link>
                  </Button>
                )}
              </EmptyContent>
            </Empty>
          ) : (
            <div className="flex flex-col gap-8">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 lg:gap-5">
                {list.items.map((product, index) => (
                  <ProductCard key={product.id} product={product} priority={index < 4} />
                ))}
              </div>

              {/* Pagination progress + Load more (FR-2.5) */}
              <div className="flex flex-col items-center gap-3 border-t pt-6">
                <p className="text-sm text-muted-foreground tabular-nums">
                  {t("catalog.showingCount", {
                    shown: list.items.length,
                    total: list.total,
                  })}
                </p>
                {list.hasMore ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    onClick={handleLoadMore}
                    disabled={isLoadingMore || isUpdating}
                    className="min-w-44"
                  >
                    {isLoadingMore ? (
                      <>
                        <LoaderCircle aria-hidden className="size-4 animate-spin" />
                        {t("catalog.loadingMore")}
                      </>
                    ) : (
                      t("catalog.loadMore")
                    )}
                  </Button>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

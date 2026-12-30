"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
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
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { t, type MessageKey } from "@/i18n";
import { useCloseOnBack } from "@/client/use-close-on-back";
import { cn } from "@/lib/utils";
import { formatPKR } from "@/shared/money";
import {
  PRODUCT_SORT_OPTIONS,
  type ProductSortOption,
  type StorefrontCategory,
  type StorefrontCategoryDetail,
  type StorefrontFacets,
  type StorefrontProductListResult,
} from "@/shared/storefront";
import {
  buildCatalogApiParams,
  buildCatalogBrowserUrl,
  countActiveCatalogFilters,
  parseStorefrontProductQuery,
  toCatalogListingParams,
  toggleSlug,
  toRawSearchParams,
  type CatalogListingParams,
} from "./catalog-url";
import { FilterPanel, type ActiveCatalogFilters } from "./filter-panel";

export type CategoryListingInitialParams = CatalogListingParams;

export interface CategoryListingProps {
  title: string;
  description?: string | null;
  /** Omit or pass null for `/shop` (all products); pass category detail for `/[category]`. */
  category?: StorefrontCategoryDetail | null;
  categoryTree?: StorefrontCategory[];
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

function serializeListingKey(
  fixedCategorySlug: string | undefined,
  params: CategoryListingInitialParams,
): string {
  return JSON.stringify([
    fixedCategorySlug ?? "",
    params.category ?? "",
    params.brand,
    params.size,
    params.color,
    params.min ?? null,
    params.max ?? null,
    params.inStock,
    params.onSale,
    Boolean(params.featured),
    params.sort,
  ]);
}

export function CategoryListing({
  title,
  description,
  category = null,
  categoryTree,
  initialList,
  initialFacets,
  initialParams,
}: CategoryListingProps) {
  const fixedCategorySlug = category?.slug;
  const [list, setList] = React.useState<StorefrontProductListResult>(initialList);
  const [facets, setFacets] = React.useState<StorefrontFacets>(initialFacets);
  const [selectedCategory, setSelectedCategory] = React.useState<string | undefined>(
    () => (fixedCategorySlug ? undefined : initialParams.category),
  );
  const [filters, setFilters] = React.useState<ActiveCatalogFilters>({
    brand: initialParams.brand,
    size: initialParams.size,
    color: initialParams.color,
    min: initialParams.min,
    max: initialParams.max,
    inStock: initialParams.inStock,
    onSale: initialParams.onSale,
    featured: initialParams.featured,
  });
  const [sort, setSort] = React.useState<ProductSortOption>(initialParams.sort);
  const [isUpdating, setIsUpdating] = React.useState(false);
  const [isLoadingMore, setIsLoadingMore] = React.useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = React.useState(false);
  useCloseOnBack(mobileSheetOpen, () => setMobileSheetOpen(false));
  const [tabletSidebarOpen, setTabletSidebarOpen] = React.useState(false);

  const abortRef = React.useRef<AbortController | null>(null);
  const loadMoreAbortRef = React.useRef<AbortController | null>(null);
  const serverKey = serializeListingKey(fixedCategorySlug, initialParams);
  const prevServerKeyRef = React.useRef(serverKey);
  // Which params the list on screen belongs to.
  const shownKeyRef = React.useRef(serverKey);

  React.useEffect(() => {
    return () => {
      abortRef.current?.abort();
      loadMoreAbortRef.current?.abort();
    };
  }, []);

  const activeCategorySlug = fixedCategorySlug ?? selectedCategory;
  const activeFilterCount = countActiveCatalogFilters(
    filters,
    fixedCategorySlug ? undefined : selectedCategory,
  );
  const hasActiveFilters = activeFilterCount > 0;

  const fetchUpdatedListing = React.useCallback(
    async (
      nextSelectedCategory: string | undefined,
      nextFilters: ActiveCatalogFilters,
      nextSort: ProductSortOption,
    ) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const resolvedCategory = fixedCategorySlug ?? nextSelectedCategory;
      if (!fixedCategorySlug) {
        setSelectedCategory(nextSelectedCategory);
      }
      setFilters(nextFilters);
      setSort(nextSort);
      setIsUpdating(true);
      shownKeyRef.current = serializeListingKey(fixedCategorySlug, {
        ...nextFilters,
        category: fixedCategorySlug ? undefined : nextSelectedCategory,
        sort: nextSort,
      });

      if (typeof window !== "undefined") {
        window.history.replaceState(
          null,
          "",
          buildCatalogBrowserUrl(fixedCategorySlug, nextSelectedCategory, nextFilters, nextSort),
        );
      }

      try {
        const productsQs = buildCatalogApiParams(
          resolvedCategory,
          nextFilters,
          nextSort,
          1,
          list.limit,
        ).toString();
        const facetsQs = buildCatalogApiParams(
          resolvedCategory,
          nextFilters,
          nextSort,
        ).toString();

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
          toast.error(t("orders.ui.error.network"));
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsUpdating(false);
        }
      }
    },
    [fixedCategorySlug, list.limit],
  );

  // A link to another category or `/shop?…` brings new server props: show them.
  React.useEffect(() => {
    if (prevServerKeyRef.current === serverKey) return;
    prevServerKeyRef.current = serverKey;
    shownKeyRef.current = serverKey;
    abortRef.current?.abort();
    loadMoreAbortRef.current?.abort();
    setList(initialList);
    setFacets(initialFacets);
    setSelectedCategory(fixedCategorySlug ? undefined : initialParams.category);
    setFilters({
      brand: initialParams.brand,
      size: initialParams.size,
      color: initialParams.color,
      min: initialParams.min,
      max: initialParams.max,
      inStock: initialParams.inStock,
      onSale: initialParams.onSale,
      featured: initialParams.featured,
    });
    setSort(initialParams.sort);
    setIsUpdating(false);
    setIsLoadingMore(false);
  }, [serverKey, fixedCategorySlug, initialList, initialFacets, initialParams]);

  // The URL is the source of truth: filters picked here are written to it (replaceState), and
  // Back/Forward can restore this page as the server first rendered it, before those filters.
  // So on mount, if the address bar asks for something else, load that.
  React.useEffect(() => {
    const urlParams = toCatalogListingParams(
      parseStorefrontProductQuery(toRawSearchParams(new URLSearchParams(window.location.search)), fixedCategorySlug),
      fixedCategorySlug,
    );
    if (serializeListingKey(fixedCategorySlug, urlParams) === shownKeyRef.current) return;
    const { category: urlCategory, sort: urlSort, ...urlFilters } = urlParams;
    void fetchUpdatedListing(urlCategory, urlFilters, urlSort);
    // Mount only: later URL changes come from this component or bring new server props.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLoadMore = async () => {
    if (isLoadingMore || !list.hasMore) return;
    loadMoreAbortRef.current?.abort();
    const controller = new AbortController();
    loadMoreAbortRef.current = controller;
    setIsLoadingMore(true);
    try {
      const nextPage = list.page + 1;
      const qs = buildCatalogApiParams(
        activeCategorySlug,
        filters,
        sort,
        nextPage,
        list.limit,
      ).toString();
      const res = await fetch(`/api/products?${qs}`, { signal: controller.signal });
      if (!res.ok) throw new Error("Failed to load more products");
      const pageData = (await res.json()) as StorefrontProductListResult;
      if (controller.signal.aborted) return;
      setList((prev) => {
        const existingIds = new Set(prev.items.map((p) => p.id));
        const appended = pageData.items.filter((p) => !existingIds.has(p.id));
        return {
          ...pageData,
          items: [...prev.items, ...appended],
        };
      });
    } catch (error) {
      if ((error as Error)?.name !== "AbortError") {
        toast.error(t("orders.ui.error.network"));
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsLoadingMore(false);
      }
    }
  };

  const handleSelectCategory = (slug: string | undefined) => {
    void fetchUpdatedListing(slug, filters, sort);
  };

  const handleToggleBrand = (slug: string) => {
    void fetchUpdatedListing(selectedCategory, { ...filters, brand: toggleSlug(filters.brand, slug) }, sort);
  };

  const handleToggleSize = (slug: string) => {
    void fetchUpdatedListing(selectedCategory, { ...filters, size: toggleSlug(filters.size, slug) }, sort);
  };

  const handleToggleColor = (slug: string) => {
    void fetchUpdatedListing(selectedCategory, { ...filters, color: toggleSlug(filters.color, slug) }, sort);
  };

  const handleApplyPrice = (minPaisa?: number, maxPaisa?: number) => {
    void fetchUpdatedListing(selectedCategory, { ...filters, min: minPaisa, max: maxPaisa }, sort);
  };

  const handleToggleInStock = (checked: boolean) => {
    void fetchUpdatedListing(selectedCategory, { ...filters, inStock: checked }, sort);
  };

  const handleToggleOnSale = (checked: boolean) => {
    void fetchUpdatedListing(selectedCategory, { ...filters, onSale: checked }, sort);
  };

  const handleClearFeatured = () => {
    void fetchUpdatedListing(selectedCategory, { ...filters, featured: false }, sort);
  };

  const handleClearAll = () => {
    void fetchUpdatedListing(
      undefined,
      { brand: [], size: [], color: [], min: undefined, max: undefined, inStock: false, onSale: false, featured: false },
      sort,
    );
  };

  const handleSortChange = (value: string) => {
    const nextSort = value as ProductSortOption;
    void fetchUpdatedListing(selectedCategory, filters, nextSort);
  };

  // Build removable active filter pills.
  const categoryLabels = new Map<string, string>();
  if (categoryTree) {
    for (const root of categoryTree) {
      categoryLabels.set(root.slug, root.name);
      for (const child of root.children ?? []) {
        categoryLabels.set(child.slug, child.name);
      }
    }
  }
  for (const cat of facets.categories) {
    if (!categoryLabels.has(cat.slug)) categoryLabels.set(cat.slug, cat.label);
  }
  const brandLabels = new Map(facets.brands.map((b) => [b.slug, b.label]));
  const sizeLabels = new Map(facets.sizes.map((s) => [s.slug, s.label]));
  const colorLabels = new Map(facets.colors.map((c) => [c.slug, c.label]));

  const activePills: Array<{ key: string; label: string; onRemove: () => void }> = [];
  if (!fixedCategorySlug && selectedCategory) {
    const label = categoryLabels.get(selectedCategory) ?? selectedCategory;
    activePills.push({
      key: `category:${selectedCategory}`,
      label: `${t("catalog.filter.category")}: ${label}`,
      onRemove: () => handleSelectCategory(undefined),
    });
  }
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
      label: t("catalog.activeFilter.inStock"),
      onRemove: () => handleToggleInStock(false),
    });
  }
  if (filters.onSale) {
    activePills.push({
      key: "onSale",
      label: t("catalog.activeFilter.onSale"),
      onRemove: () => handleToggleOnSale(false),
    });
  }
  if (filters.featured) {
    activePills.push({
      key: "featured",
      label: t("catalog.badge.featured"),
      onRemove: handleClearFeatured,
    });
  }

  const totalLabel =
    list.total === 1
      ? t("catalog.countOne")
      : t("catalog.countMany", { count: list.total });

  const progressRatio = list.total > 0 ? Math.min(1, list.items.length / list.total) : 0;

  const filterPanelSharedProps = {
    facets,
    filters,
    hasActiveFilters,
    disabled: isUpdating,
    categoryTree,
    currentCategorySlug: fixedCategorySlug,
    selectedCategory: fixedCategorySlug ? undefined : selectedCategory,
    onSelectCategory: fixedCategorySlug ? undefined : handleSelectCategory,
    onToggleBrand: handleToggleBrand,
    onToggleSize: handleToggleSize,
    onToggleColor: handleToggleColor,
    onApplyPrice: handleApplyPrice,
    onToggleInStock: handleToggleInStock,
    onToggleOnSale: handleToggleOnSale,
    onClearAll: handleClearAll,
  };

  const chipClass =
    "inline-flex min-h-11 shrink-0 items-center rounded-full px-4 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 lg:min-h-9";
  const chipActiveClass = "bg-primary-soft text-primary-foreground";
  const chipIdleClass = "bg-surface text-muted-foreground hover:bg-surface-high hover:text-foreground";

  const chips =
    category && category.children.length > 0 ? (
      <nav aria-label={t("catalog.filter.subcategories")} className="flex min-w-0 gap-2 overflow-x-auto p-0.5">
        <Link
          href={`/${category.slug}`}
          aria-current="page"
          aria-label={t("nav.viewAllCategory", { name: category.name })}
          className={cn(chipClass, chipActiveClass)}
        >
          {t("catalog.chips.all")}
        </Link>
        {category.children.map((child) => (
          <Link key={child.id} href={`/${child.slug}`} className={cn(chipClass, chipIdleClass)}>
            {child.name}
          </Link>
        ))}
      </nav>
    ) : !category && categoryTree && categoryTree.length > 0 ? (
      <nav aria-label={t("catalog.filter.category")} className="flex min-w-0 gap-2 overflow-x-auto p-0.5">
        <button
          type="button"
          disabled={isUpdating}
          aria-pressed={!selectedCategory}
          onClick={() => handleSelectCategory(undefined)}
          className={cn(chipClass, !selectedCategory ? chipActiveClass : chipIdleClass)}
        >
          {t("catalog.chips.all")}
        </button>
        {categoryTree.map((root) => {
          const active = selectedCategory === root.slug;
          return (
            <button
              key={root.id}
              type="button"
              disabled={isUpdating}
              aria-pressed={active}
              onClick={() => handleSelectCategory(active ? undefined : root.slug)}
              className={cn(chipClass, active ? chipActiveClass : chipIdleClass)}
            >
              {root.name}
            </button>
          );
        })}
      </nav>
    ) : null;

  // Sort selector (FR-2.4): in the phone/tablet toolbar, and beside the chips on desktop.
  const sortControl = (
    <div className="flex items-center gap-2.5">
      <span className="hidden text-xs font-medium tracking-wider text-muted-foreground uppercase sm:inline">
        {t("catalog.sort.label")}
      </span>
      <Select value={sort} onValueChange={handleSortChange} disabled={isUpdating}>
        <SelectTrigger aria-label={t("catalog.sort.label")} className="min-w-[11.5rem] font-medium">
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
  );

  return (
    <div className="flex flex-col gap-4 lg:gap-6">
      <header className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="font-heading text-3xl font-semibold tracking-tight text-foreground lg:text-4xl">{title}</h1>
          <p className="hidden text-sm text-muted-foreground tabular-nums lg:block">
            {t("catalog.showingCount", { shown: list.items.length, total: list.total })}
          </p>
        </div>
        {description ? <p className="max-w-2xl text-sm text-muted-foreground">{description}</p> : null}
      </header>

      {/* Category / Sub-category quick navigation chips (FR-2.1) */}
      <div className="flex items-center justify-between gap-4">
        {chips ?? <span />}
        <div className="hidden shrink-0 lg:block">{sortControl}</div>
      </div>

      {/* Toolbar: sticky on mobile/tablet below header; static on desktop */}
      <div className="sticky top-[var(--store-header-h,6.5rem)] z-30 -mx-4 flex flex-wrap items-center justify-between gap-3 bg-background/95 px-4 py-2.5 backdrop-blur supports-backdrop-filter:bg-background/85 sm:-mx-6 sm:px-6 lg:hidden">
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
                <SheetDescription className="sr-only">{t("catalog.filters")}</SheetDescription>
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

        {sortControl}
      </div>

      {/* Main layout: Desktop sidebar + Tablet collapsible sidebar + Product grid */}
      <div className="flex items-start gap-6 lg:gap-8">
        {/* Desktop (>= 1024px): always-visible left sidebar */}
        <aside
          aria-label={t("catalog.filters")}
          className="hidden w-64 shrink-0 rounded-xl bg-surface p-5 lg:block"
        >
          <FilterPanel idPrefix="desktop" {...filterPanelSharedProps} />
        </aside>

        {/* Tablet (640px–1023px): collapsible left sidebar */}
        {tabletSidebarOpen ? (
          <aside
            aria-label={t("catalog.filters")}
            className="hidden w-60 shrink-0 rounded-xl bg-surface p-4 sm:block lg:hidden"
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
      {/* Removable active filter pills */}
      {activePills.length > 0 ? (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {activePills.map((pill) => (
            <button
              key={pill.key}
              type="button"
              onClick={pill.onRemove}
              disabled={isUpdating}
              aria-label={t("catalog.removeFilter", { label: pill.label })}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface px-3 text-xs font-medium text-foreground transition-colors hover:bg-surface-high focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 lg:min-h-8"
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
            className="text-xs font-medium text-brand hover:bg-brand-soft hover:text-brand-soft-foreground"
          >
            {t("catalog.clearFilters")}
          </Button>
        </div>
      ) : null}
          {list.items.length === 0 ? (
            <Empty className="rounded-xl bg-surface py-14">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Package aria-hidden />
                </EmptyMedia>
                <EmptyTitle role="heading" aria-level={2}>
                  {hasActiveFilters
                    ? category
                      ? t("catalog.empty.title")
                      : t("catalog.empty.shopTitle")
                    : category
                      ? t("catalog.empty.categoryTitle")
                      : t("catalog.empty.shopTitle")}
                </EmptyTitle>
                <EmptyDescription>
                  {hasActiveFilters
                    ? category
                      ? t("catalog.empty.body")
                      : t("catalog.empty.shopBody")
                    : category
                      ? t("catalog.empty.categoryBody")
                      : t("catalog.empty.shopBody")}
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
              <h2 className="sr-only">{t("catalog.productsHeading")}</h2>
              <div className="grid grid-cols-2 gap-x-3 gap-y-6 md:grid-cols-3 lg:grid-cols-4 lg:gap-x-4 lg:gap-y-8">
                {list.items.map((product, index) => (
                  <ProductCard key={product.id} product={product} priority={index < 4} />
                ))}
              </div>

              {/* Pagination progress + Load more (FR-2.5) */}
              <div className="flex flex-col items-center gap-3 pt-4">
                <p className="text-xs text-muted-foreground tabular-nums">
                  {t("catalog.showingCount", {
                    shown: list.items.length,
                    total: list.total,
                  })}
                </p>
                <div
                  aria-hidden
                  className="h-1 w-full max-w-xs overflow-hidden rounded-full bg-surface-high"
                >
                  <div
                    className="h-full origin-left rounded-full bg-brand transition-transform duration-300 ease-out"
                    style={{ transform: `scaleX(${progressRatio})` }}
                  />
                </div>
                {list.hasMore ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="lg"
                    onClick={handleLoadMore}
                    disabled={isLoadingMore || isUpdating}
                    className="bg-surface-high px-8 hover:bg-surface-highest"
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

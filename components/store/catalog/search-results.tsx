"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import ArrowRight from "lucide-react/icons/arrow-right";
import LoaderCircle from "lucide-react/icons/loader-circle";
import Search from "lucide-react/icons/search";
import SearchX from "lucide-react/icons/search-x";
import SlidersHorizontal from "lucide-react/icons/sliders-horizontal";
import X from "lucide-react/icons/x";
import { routes } from "@/components/store/links";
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
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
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
import { Skeleton } from "@/components/ui/skeleton";
import { t, type MessageKey } from "@/i18n";
import { useCloseOnBack } from "@/client/use-close-on-back";
import { cn } from "@/lib/utils";
import { formatPKR } from "@/shared/money";
import {
  SEARCH_SORT_OPTIONS,
  type SearchSortOption,
  type StorefrontFacets,
  type StorefrontProductCard,
  type StorefrontSearchResult,
} from "@/shared/storefront";
import {
  buildBrowserSearchUrl,
  buildSearchApiParams,
  parseStorefrontSearchQuery,
  toggleSlug,
  toRawSearchParams,
  toSearchListingParams,
  type SearchListingParams,
} from "./catalog-url";
import { FilterPanel, type ActiveCatalogFilters } from "./filter-panel";

export type SearchResultsInitialParams = SearchListingParams;

export interface SearchResultsProps {
  initialResult: StorefrontSearchResult;
  initialFacets: StorefrontFacets;
  initialParams: SearchResultsInitialParams;
}

const sortLabelKeys: Record<SearchSortOption, MessageKey> = {
  relevance: "search.sort.relevance",
  newest: "search.sort.newest",
  price_asc: "search.sort.price_asc",
  price_desc: "search.sort.price_desc",
  best_selling: "search.sort.best_selling",
};

function serializeInitialParams(params: SearchResultsInitialParams): string {
  return JSON.stringify([
    params.q,
    params.category ?? "",
    params.brand,
    params.size,
    params.color,
    params.min ?? null,
    params.max ?? null,
    params.inStock,
    params.onSale,
    params.sort,
  ]);
}

function countActiveSearchFilters(
  category: string | undefined,
  filters: ActiveCatalogFilters,
): number {
  return (
    (category ? 1 : 0) +
    filters.brand.length +
    filters.size.length +
    filters.color.length +
    (filters.min !== undefined || filters.max !== undefined ? 1 : 0) +
    (filters.inStock ? 1 : 0) +
    (filters.onSale ? 1 : 0)
  );
}

function PopularProductsSection({ products }: { products: StorefrontProductCard[] }) {
  if (products.length === 0) return null;

  return (
    <section aria-labelledby="search-popular-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="search-popular-heading"
          className="font-heading text-lg font-semibold tracking-tight text-foreground sm:text-xl"
        >
          {t("search.popular.heading")}
        </h2>
        <Button variant="ghost" size="sm" asChild>
          <Link href={routes.shop}>
            {t("search.popular.viewAll")}
            <ArrowRight aria-hidden className="size-4" />
          </Link>
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 lg:gap-5">
        {products.map((product, index) => (
          <ProductCard key={product.id} product={product} priority={index < 4} />
        ))}
      </div>
    </section>
  );
}

function ProductGridSkeleton() {
  return (
    <div
      aria-hidden
      className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 lg:gap-5"
    >
      {Array.from({ length: 8 }, (_, index) => (
        <div key={index} className="flex flex-col gap-2.5">
          <Skeleton className="aspect-square w-full rounded-xl" />
          <Skeleton className="h-3.5 w-1/2" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-1/3" />
        </div>
      ))}
    </div>
  );
}

export function SearchResults({
  initialResult,
  initialFacets,
  initialParams,
}: SearchResultsProps) {
  const router = useRouter();
  const [query, setQuery] = React.useState(initialParams.q);
  const [searchInput, setSearchInput] = React.useState(initialParams.q);
  const [result, setResult] = React.useState<StorefrontSearchResult>(initialResult);
  const [facets, setFacets] = React.useState<StorefrontFacets>(initialFacets);
  const [category, setCategory] = React.useState<string | undefined>(initialParams.category);
  const [filters, setFilters] = React.useState<ActiveCatalogFilters>({
    brand: initialParams.brand,
    size: initialParams.size,
    color: initialParams.color,
    min: initialParams.min,
    max: initialParams.max,
    inStock: initialParams.inStock,
    onSale: initialParams.onSale,
  });
  const [sort, setSort] = React.useState<SearchSortOption>(initialParams.sort);
  const [isUpdating, setIsUpdating] = React.useState(false);
  const [isLoadingMore, setIsLoadingMore] = React.useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = React.useState(false);
  useCloseOnBack(mobileSheetOpen, () => setMobileSheetOpen(false));
  const [tabletSidebarOpen, setTabletSidebarOpen] = React.useState(false);

  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const abortRef = React.useRef<AbortController | null>(null);
  const loadMoreAbortRef = React.useRef<AbortController | null>(null);
  const serverKey = serializeInitialParams(initialParams);
  const prevServerKeyRef = React.useRef(serverKey);
  // Which params the results on screen belong to.
  const shownKeyRef = React.useRef(serverKey);

  React.useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const trimmedQuery = query.trim();
  const activeFilterCount = countActiveSearchFilters(category, filters);
  const hasActiveFilters = activeFilterCount > 0;

  const fetchUpdatedSearch = React.useCallback(
    async (
      nextCategory: string | undefined,
      nextFilters: ActiveCatalogFilters,
      nextSort: SearchSortOption,
      nextQuery: string = trimmedQuery,
    ) => {
      abortRef.current?.abort();
      loadMoreAbortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setQuery(nextQuery);
      setCategory(nextCategory);
      setFilters(nextFilters);
      setSort(nextSort);
      setIsUpdating(true);
      shownKeyRef.current = serializeInitialParams({ ...nextFilters, q: nextQuery, category: nextCategory, sort: nextSort });

      if (typeof window !== "undefined") {
        window.history.replaceState(
          null,
          "",
          buildBrowserSearchUrl(nextQuery, nextCategory, nextFilters, nextSort),
        );
      }

      try {
        const searchQs = buildSearchApiParams(
          nextQuery,
          nextCategory,
          nextFilters,
          nextSort,
          1,
          result.limit,
        ).toString();
        const facetsQs = buildSearchApiParams(
          nextQuery,
          nextCategory,
          nextFilters,
          nextSort,
        ).toString();

        const [searchRes, facetsRes] = await Promise.all([
          fetch(`/api/search?${searchQs}`, { signal: controller.signal }),
          fetch(`/api/search/facets?${facetsQs}`, { signal: controller.signal }),
        ]);

        if (!searchRes.ok || !facetsRes.ok) {
          throw new Error("Failed to refresh search results");
        }

        const [nextResult, nextFacets] = (await Promise.all([
          searchRes.json(),
          facetsRes.json(),
        ])) as [StorefrontSearchResult, StorefrontFacets];

        if (!controller.signal.aborted) {
          setResult(nextResult);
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
    [trimmedQuery, result.limit],
  );

  // A new search (header autocomplete, search submit) brings new server props: show them.
  React.useEffect(() => {
    if (prevServerKeyRef.current === serverKey) return;
    prevServerKeyRef.current = serverKey;
    shownKeyRef.current = serverKey;
    abortRef.current?.abort();
    setQuery(initialParams.q);
    setSearchInput(initialParams.q);
    setResult(initialResult);
    setFacets(initialFacets);
    setCategory(initialParams.category);
    setFilters({
      brand: initialParams.brand,
      size: initialParams.size,
      color: initialParams.color,
      min: initialParams.min,
      max: initialParams.max,
      inStock: initialParams.inStock,
      onSale: initialParams.onSale,
    });
    setSort(initialParams.sort);
    setIsUpdating(false);
    setIsLoadingMore(false);
  }, [serverKey, initialResult, initialFacets, initialParams]);

  // The URL is the source of truth (see CategoryListing): on mount, if the address bar holds
  // filters or a sort picked here before Back/Forward restored the first render, load them.
  React.useEffect(() => {
    const urlParams = toSearchListingParams(
      parseStorefrontSearchQuery(toRawSearchParams(new URLSearchParams(window.location.search))),
    );
    if (serializeInitialParams(urlParams) === shownKeyRef.current) return;
    const { q: urlQuery, category: urlCategory, sort: urlSort, ...urlFilters } = urlParams;
    setSearchInput(urlQuery);
    void fetchUpdatedSearch(urlCategory, urlFilters, urlSort, urlQuery.trim());
    // Mount only: later URL changes come from this component or bring new server props.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSearchSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextQ = searchInput.trim();
    if (nextQ === trimmedQuery) {
      if (hasActiveFilters || sort !== "relevance") {
        void fetchUpdatedSearch(
          undefined,
          { brand: [], size: [], color: [], min: undefined, max: undefined, inStock: false, onSale: false },
          "relevance",
        );
      }
      return;
    }
    const targetUrl = nextQ ? `/search?q=${encodeURIComponent(nextQ)}` : "/search";
    router.push(targetUrl);
  };

  const handleClearSearchInput = () => {
    setSearchInput("");
    searchInputRef.current?.focus();
  };

  const handleLoadMore = async () => {
    if (isLoadingMore || !result.hasMore) return;
    loadMoreAbortRef.current?.abort();
    const controller = new AbortController();
    loadMoreAbortRef.current = controller;
    setIsLoadingMore(true);
    try {
      const nextPage = result.page + 1;
      const qs = buildSearchApiParams(
        trimmedQuery,
        category,
        filters,
        sort,
        nextPage,
        result.limit,
      ).toString();
      const res = await fetch(`/api/search?${qs}`, { signal: controller.signal });
      if (!res.ok) throw new Error("Failed to load more results");
      const pageData = (await res.json()) as StorefrontSearchResult;
      if (controller.signal.aborted) return;
      setResult((prev) => {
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
    void fetchUpdatedSearch(slug, filters, sort);
  };

  const handleToggleBrand = (slug: string) => {
    void fetchUpdatedSearch(
      category,
      { ...filters, brand: toggleSlug(filters.brand, slug) },
      sort,
    );
  };

  const handleToggleSize = (slug: string) => {
    void fetchUpdatedSearch(
      category,
      { ...filters, size: toggleSlug(filters.size, slug) },
      sort,
    );
  };

  const handleToggleColor = (slug: string) => {
    void fetchUpdatedSearch(
      category,
      { ...filters, color: toggleSlug(filters.color, slug) },
      sort,
    );
  };

  const handleApplyPrice = (minPaisa?: number, maxPaisa?: number) => {
    void fetchUpdatedSearch(category, { ...filters, min: minPaisa, max: maxPaisa }, sort);
  };

  const handleToggleInStock = (checked: boolean) => {
    void fetchUpdatedSearch(category, { ...filters, inStock: checked }, sort);
  };

  const handleToggleOnSale = (checked: boolean) => {
    void fetchUpdatedSearch(category, { ...filters, onSale: checked }, sort);
  };

  const handleClearAll = () => {
    void fetchUpdatedSearch(
      undefined,
      { brand: [], size: [], color: [], min: undefined, max: undefined, inStock: false, onSale: false },
      sort,
    );
  };

  const handleSortChange = (value: string) => {
    const nextSort = value as SearchSortOption;
    void fetchUpdatedSearch(category, filters, nextSort);
  };

  // Build removable active filter pills.
  const categoryLabels = new Map(facets.categories.map((c) => [c.slug, c.label]));
  const brandLabels = new Map(facets.brands.map((b) => [b.slug, b.label]));
  const sizeLabels = new Map(facets.sizes.map((s) => [s.slug, s.label]));
  const colorLabels = new Map(facets.colors.map((c) => [c.slug, c.label]));

  const activePills: Array<{ key: string; label: string; onRemove: () => void }> = [];
  if (category) {
    const label = categoryLabels.get(category) ?? category;
    activePills.push({
      key: `category:${category}`,
      label: `${t("search.filter.category")}: ${label}`,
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

  const totalLabel =
    result.total === 1
      ? t("search.countOne", { query: trimmedQuery })
      : t("search.countMany", { count: result.total, query: trimmedQuery });

  const progressRatio = result.total > 0 ? Math.min(1, result.items.length / result.total) : 0;

  const filterPanelSharedProps = {
    facets,
    filters,
    hasActiveFilters,
    disabled: isUpdating,
    selectedCategory: category,
    onSelectCategory: handleSelectCategory,
    onToggleBrand: handleToggleBrand,
    onToggleSize: handleToggleSize,
    onToggleColor: handleToggleColor,
    onApplyPrice: handleApplyPrice,
    onToggleInStock: handleToggleInStock,
    onToggleOnSale: handleToggleOnSale,
    onClearAll: handleClearAll,
  };

  const isEmptyQueryState = !trimmedQuery;
  const isNoResultsUnfilteredState = Boolean(trimmedQuery) && result.total === 0 && !hasActiveFilters && !isUpdating;

  return (
    <div className="flex flex-col gap-6">
      {/* Top search refinement form (FR-3.1) */}
      <form
        action="/search"
        method="get"
        role="search"
        onSubmit={handleSearchSubmit}
        className="flex w-full max-w-2xl items-center gap-2"
      >
        <InputGroup className="flex-1 bg-background">
          <InputGroupAddon align="inline-start">
            <Search aria-hidden className="size-4" />
          </InputGroupAddon>
          <InputGroupInput
            ref={searchInputRef}
            name="q"
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t("search.placeholder")}
            aria-label={t("header.searchLabel")}
            autoComplete="off"
          />
          {searchInput ? (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                type="button"
                size="icon-sm"
                aria-label={t("search.clear")}
                onClick={handleClearSearchInput}
              >
                <X aria-hidden className="size-4" />
              </InputGroupButton>
            </InputGroupAddon>
          ) : null}
        </InputGroup>
        <Button type="submit" className="shrink-0">
          {t("search.submit")}
        </Button>
      </form>

      {/* State 1: Empty query */}
      {isEmptyQueryState ? (
        <div className="flex flex-col gap-8">
          <Empty className="border py-12">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Search aria-hidden />
              </EmptyMedia>
              <EmptyTitle role="heading" aria-level={2} className="wrap-anywhere">{t("search.empty.promptTitle")}</EmptyTitle>
              <EmptyDescription>{t("search.empty.promptBody")}</EmptyDescription>
            </EmptyHeader>
          </Empty>

          <PopularProductsSection products={result.popular} />
        </div>
      ) : isNoResultsUnfilteredState ? (
        /* State 2: No results with no active filters (FR-3.3) */
        <div className="flex flex-col gap-8">
          <Empty className="border py-12">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <SearchX aria-hidden />
              </EmptyMedia>
              <EmptyTitle role="heading" aria-level={2} className="wrap-anywhere">{t("search.empty.noResultsTitle", { query: trimmedQuery })}</EmptyTitle>
              <EmptyDescription>{t("search.empty.noResultsBody")}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button asChild variant="outline">
                <Link href="/">{t("catalog.empty.backHome")}</Link>
              </Button>
            </EmptyContent>
          </Empty>

          <PopularProductsSection products={result.popular} />
        </div>
      ) : (
        /* State 3: Results present OR 0 results with active filters */
        <div className="flex flex-col gap-5">
          {/* Toolbar: sticky on mobile/tablet below header; static on desktop */}
          <div className="sticky top-[var(--store-header-h,6.5rem)] z-30 -mx-4 flex flex-wrap items-center justify-between gap-3 border-y bg-background/95 px-4 py-2.5 backdrop-blur supports-backdrop-filter:bg-background/85 sm:-mx-6 sm:px-6 lg:static lg:mx-0 lg:bg-transparent lg:px-0 lg:py-3 lg:backdrop-blur-none">
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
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
                    <FilterPanel idPrefix="search-mobile" {...filterPanelSharedProps} />
                  </div>
                  <SheetFooter className="border-t bg-background px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                    <Button
                      type="button"
                      size="lg"
                      className="w-full"
                      onClick={() => setMobileSheetOpen(false)}
                    >
                      {t("catalog.applyFilters")} ({result.total})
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

              <p
                className="min-w-0 break-words text-sm text-muted-foreground tabular-nums"
                aria-live="polite"
              >
                {totalLabel}
              </p>
              {isUpdating ? (
                <LoaderCircle aria-hidden className="size-4 shrink-0 animate-spin text-muted-foreground" />
              ) : null}
            </div>

            {/* Sort selector (FR-3.1) */}
            <div className="flex items-center gap-2">
              <span className="hidden text-sm text-muted-foreground sm:inline">
                {t("catalog.sort.label")}
              </span>
              <Select value={sort} onValueChange={handleSortChange} disabled={isUpdating}>
                <SelectTrigger
                  aria-label={t("catalog.sort.label")}
                  className="min-w-[10.5rem] sm:min-w-[11.5rem]"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
                  {SEARCH_SORT_OPTIONS.map((option) => (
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
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-brand-soft px-3 text-xs font-medium text-brand-soft-foreground transition-colors hover:bg-brand-soft/80 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 lg:min-h-8"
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

          {/* Main layout: Desktop sidebar + Tablet collapsible sidebar + Product grid */}
          <div className="flex items-start gap-6 lg:gap-8">
            {/* Desktop (>= 1024px): fixed left sidebar */}
            <aside
              aria-label={t("catalog.filters")}
              className="hidden w-64 shrink-0 rounded-xl bg-card shadow-card p-4 lg:sticky lg:top-[calc(var(--store-header-h,7rem)+1rem)] lg:block lg:max-h-[calc(100dvh-var(--store-header-h,7rem)-2rem)] lg:overflow-y-auto"
            >
              <FilterPanel idPrefix="search-desktop" {...filterPanelSharedProps} />
            </aside>

            {/* Tablet (640px–1023px): collapsible left sidebar */}
            {tabletSidebarOpen ? (
              <aside
                aria-label={t("catalog.filters")}
                className="hidden w-60 shrink-0 rounded-xl bg-card shadow-card p-4 sm:block lg:hidden"
              >
                <FilterPanel idPrefix="search-tablet" {...filterPanelSharedProps} />
              </aside>
            ) : null}

            {/* Results grid & pagination */}
            <div
              className={cn(
                "min-w-0 flex-1 transition-opacity duration-150",
                isUpdating && result.items.length > 0 && "opacity-60",
              )}
              aria-busy={isUpdating}
            >
              {isUpdating && result.items.length === 0 ? (
                <ProductGridSkeleton />
              ) : result.items.length === 0 ? (
                <Empty className="border py-14">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <SearchX aria-hidden />
                    </EmptyMedia>
                    <EmptyTitle role="heading" aria-level={2} className="wrap-anywhere">
                      {t("search.empty.filteredTitle", { query: trimmedQuery })}
                    </EmptyTitle>
                    <EmptyDescription>{t("search.empty.filteredBody")}</EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button type="button" variant="outline" onClick={handleClearAll}>
                      {t("catalog.clearFilters")}
                    </Button>
                  </EmptyContent>
                </Empty>
              ) : (
                <div className="flex flex-col gap-8">
                  <h2 className="sr-only">{t("catalog.productsHeading")}</h2>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 lg:gap-5">
                    {result.items.map((product, index) => (
                      <ProductCard key={product.id} product={product} priority={index < 4} />
                    ))}
                  </div>

                  {/* Pagination progress + Load more */}
                  <div className="flex flex-col items-center gap-3 border-t pt-6">
                    <p className="text-sm text-muted-foreground tabular-nums">
                      {t("search.showingCount", {
                        shown: result.items.length,
                        total: result.total,
                      })}
                    </p>
                    <div
                      aria-hidden
                      className="h-1 w-full max-w-xs overflow-hidden rounded-full bg-muted"
                    >
                      <div
                        className="h-full origin-left rounded-full bg-brand transition-transform duration-300 ease-out"
                        style={{ transform: `scaleX(${progressRatio})` }}
                      />
                    </div>
                    {result.hasMore ? (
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
      )}
    </div>
  );
}

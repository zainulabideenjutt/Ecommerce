"use client";

import * as React from "react";
import Link from "next/link";
import ChevronDown from "lucide-react/icons/chevron-down";
import RotateCcw from "lucide-react/icons/rotate-ccw";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { rupeesToPaisa } from "@/shared/money";
import type { StorefrontCategory, StorefrontFacets } from "@/shared/storefront";
import type { ActiveCatalogFilters } from "./catalog-url";

export type { ActiveCatalogFilters } from "./catalog-url";

export interface FilterPanelProps {
  /** Unique prefix per rendered copy (mobile sheet, tablet sidebar, desktop sidebar). */
  idPrefix: string;
  facets: StorefrontFacets;
  filters: ActiveCatalogFilters;
  hasActiveFilters: boolean;
  disabled?: boolean;
  /** Full category tree for collapsible parent -> child navigation on `/shop` & `/[category]`. */
  categoryTree?: StorefrontCategory[];
  /** Current fixed category route slug (on `/[category]`). */
  currentCategorySlug?: string;
  /** Optional category slug filter (used on `/shop` and `/search` to filter by category). */
  selectedCategory?: string;
  onSelectCategory?: (slug: string | undefined) => void;
  onToggleBrand: (slug: string) => void;
  onToggleSize: (slug: string) => void;
  onToggleColor: (slug: string) => void;
  onApplyPrice: (minPaisa?: number, maxPaisa?: number) => void;
  onToggleInStock: (checked: boolean) => void;
  onToggleOnSale: (checked: boolean) => void;
  onClearAll: () => void;
}

function FilterSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="py-5 first:pt-0 last:pb-0">
      <h2 className="mb-3 text-xs font-semibold tracking-wider text-foreground uppercase">{title}</h2>
      {children}
    </div>
  );
}

function CategoryTreeBranch({
  category,
  activeSlug,
  disabled,
  onSelectCategory,
  defaultOpen,
}: {
  category: StorefrontCategory;
  activeSlug?: string;
  disabled: boolean;
  onSelectCategory?: (slug: string | undefined) => void;
  defaultOpen: boolean;
}) {
  const children = category.children ?? [];
  const hasChildren = children.length > 0;
  const [open, setOpen] = React.useState(defaultOpen);
  const isSelected = activeSlug === category.slug;

  return (
    <li>
      <div className="flex items-center gap-1">
        {onSelectCategory ? (
          <button
            type="button"
            aria-pressed={isSelected}
            disabled={disabled}
            onClick={() => onSelectCategory(isSelected ? undefined : category.slug)}
            className={cn(
              "flex min-h-11 flex-1 items-center justify-between gap-2 rounded-md text-left text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 lg:min-h-8",
              isSelected ? "font-medium text-brand" : "text-foreground hover:text-brand",
            )}
          >
            <span className="truncate">{category.name}</span>
            {category.productCount > 0 ? (
              <span
                className={cn(
                  "shrink-0 text-xs tabular-nums",
                  "text-muted-foreground",
                )}
              >
                {category.productCount}
              </span>
            ) : null}
          </button>
        ) : (
          <Link
            href={`/${category.slug}`}
            aria-current={isSelected ? "page" : undefined}
            className={cn(
              "flex min-h-11 flex-1 items-center justify-between gap-2 rounded-md text-sm transition-colors lg:min-h-8",
              isSelected ? "font-medium text-brand" : "text-foreground hover:text-brand",
            )}
          >
            <span className="truncate">{category.name}</span>
            {category.productCount > 0 ? (
              <span
                className={cn(
                  "shrink-0 text-xs tabular-nums",
                  "text-muted-foreground",
                )}
              >
                {category.productCount}
              </span>
            ) : null}
          </Link>
        )}

        {hasChildren ? (
          <button
            type="button"
            aria-expanded={open}
            aria-label={t("catalog.filter.toggleSubcategories", { name: category.name })}
            onClick={() => setOpen((prev) => !prev)}
            className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-8 lg:min-w-8"
          >
            <ChevronDown
              aria-hidden
              className={cn("size-4 transition-transform duration-150", open && "rotate-180")}
            />
          </button>
        ) : null}
      </div>

      {hasChildren && open ? (
        <ul className="ms-3 mt-0.5 flex flex-col gap-0.5">
          {children.map((child) => {
            const isChildSelected = activeSlug === child.slug;
            return (
              <li key={child.id}>
                {onSelectCategory ? (
                  <button
                    type="button"
                    aria-pressed={isChildSelected}
                    disabled={disabled}
                    onClick={() => onSelectCategory(isChildSelected ? undefined : child.slug)}
                    className={cn(
                      "flex min-h-11 w-full items-center justify-between gap-2 rounded-md text-left text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 lg:min-h-7",
                      isChildSelected ? "font-medium text-brand" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <span className="truncate">{child.name}</span>
                    {child.productCount > 0 ? (
                      <span
                        className={cn(
                          "shrink-0 text-xs tabular-nums",
                          "text-muted-foreground",
                        )}
                      >
                        {child.productCount}
                      </span>
                    ) : null}
                  </button>
                ) : (
                  <Link
                    href={`/${child.slug}`}
                    aria-current={isChildSelected ? "page" : undefined}
                    className={cn(
                      "flex min-h-11 items-center justify-between gap-2 rounded-md text-sm transition-colors lg:min-h-7",
                      isChildSelected ? "font-medium text-brand" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <span className="truncate">{child.name}</span>
                    {child.productCount > 0 ? (
                      <span
                        className={cn(
                          "shrink-0 text-xs tabular-nums",
                          "text-muted-foreground",
                        )}
                      >
                        {child.productCount}
                      </span>
                    ) : null}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </li>
  );
}

function paisaToInputRupees(paisa?: number): string {
  if (paisa === undefined) return "";
  return String(Math.floor(paisa / 100));
}

export function FilterPanel({
  idPrefix,
  facets,
  filters,
  hasActiveFilters,
  disabled = false,
  categoryTree,
  currentCategorySlug,
  selectedCategory,
  onSelectCategory,
  onToggleBrand,
  onToggleSize,
  onToggleColor,
  onApplyPrice,
  onToggleInStock,
  onToggleOnSale,
  onClearAll,
}: FilterPanelProps) {
  const [minText, setMinText] = React.useState(() => paisaToInputRupees(filters.min));
  const [maxText, setMaxText] = React.useState(() => paisaToInputRupees(filters.max));

  React.useEffect(() => {
    setMinText(paisaToInputRupees(filters.min));
    setMaxText(paisaToInputRupees(filters.max));
  }, [filters.min, filters.max]);

  const handlePriceSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsedMin = minText.trim() === "" ? undefined : Number(minText.trim());
    const parsedMax = maxText.trim() === "" ? undefined : Number(maxText.trim());

    let minPaisa =
      parsedMin !== undefined && Number.isFinite(parsedMin) && parsedMin >= 0
        ? rupeesToPaisa(Math.floor(parsedMin))
        : undefined;
    let maxPaisa =
      parsedMax !== undefined && Number.isFinite(parsedMax) && parsedMax >= 0
        ? rupeesToPaisa(Math.floor(parsedMax))
        : undefined;

    if (minPaisa !== undefined && maxPaisa !== undefined && minPaisa > maxPaisa) {
      [minPaisa, maxPaisa] = [maxPaisa, minPaisa];
    }
    onApplyPrice(minPaisa, maxPaisa);
  };

  const inStockId = `${idPrefix}-in-stock`;
  const onSaleId = `${idPrefix}-on-sale`;
  const minPriceId = `${idPrefix}-price-min`;
  const maxPriceId = `${idPrefix}-price-max`;
  const activeTreeSlug = currentCategorySlug ?? selectedCategory;

  return (
    <div className="flex flex-col divide-y divide-surface-highest" aria-disabled={disabled || undefined}>
      {hasActiveFilters ? (
        <div className="pb-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClearAll}
            disabled={disabled}
            className="w-full justify-start px-2 text-brand hover:bg-brand-soft hover:text-brand-soft-foreground"
          >
            <RotateCcw aria-hidden className="size-3.5" />
            {t("catalog.clearFilters")}
          </Button>
        </div>
      ) : null}

      {categoryTree && categoryTree.length > 0 ? (
        <FilterSection title={t("catalog.filter.category")}>
          <ul className="flex flex-col gap-0.5">
            {onSelectCategory && selectedCategory ? (
              <li>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onSelectCategory(undefined)}
                  className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2 text-left text-sm text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 lg:min-h-8"
                >
                  <span className="truncate">{t("catalog.filter.allCategories")}</span>
                </button>
              </li>
            ) : null}
            {categoryTree.map((cat, idx) => {
              const containsActive =
                activeTreeSlug === cat.slug ||
                Boolean(cat.children?.some((child) => child.slug === activeTreeSlug));
              return (
                <CategoryTreeBranch
                  key={cat.id}
                  category={cat}
                  activeSlug={activeTreeSlug}
                  disabled={disabled}
                  onSelectCategory={onSelectCategory}
                  defaultOpen={containsActive || idx === 0}
                />
              );
            })}
          </ul>
        </FilterSection>
      ) : facets.categories.length > 0 ? (
        <FilterSection
          title={onSelectCategory ? t("search.filter.category") : t("catalog.filter.subcategories")}
        >
          {onSelectCategory ? (
            <ul className="flex flex-col gap-0.5">
              {selectedCategory ? (
                <li>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onSelectCategory(undefined)}
                    className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2 text-left text-sm text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 lg:min-h-8"
                  >
                    <span className="truncate">{t("search.filter.allCategories")}</span>
                  </button>
                </li>
              ) : null}
              {facets.categories.map((cat) => {
                const selected = selectedCategory === cat.slug;
                return (
                  <li key={cat.slug}>
                    <button
                      type="button"
                      aria-pressed={selected}
                      disabled={disabled}
                      onClick={() => onSelectCategory(selected ? undefined : cat.slug)}
                      className={cn(
                        "flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2 text-left text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 lg:min-h-8",
                        selected
                          ? "bg-brand-soft font-medium text-brand-soft-foreground"
                          : "text-foreground hover:bg-muted",
                      )}
                    >
                      <span className="truncate">{cat.label}</span>
                      <span
                        className={cn(
                          "shrink-0 text-xs tabular-nums",
                          selected ? "text-brand-soft-foreground/80" : "text-muted-foreground",
                        )}
                      >
                        {cat.count}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {facets.categories.map((cat) => (
                <li key={cat.slug}>
                  <Link
                    href={`/${cat.slug}`}
                    className="flex min-h-11 items-center justify-between gap-2 rounded-lg px-2 text-sm text-foreground transition-colors hover:bg-muted lg:min-h-8"
                  >
                    <span className="truncate">{cat.label}</span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {cat.count}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </FilterSection>
      ) : null}

      <FilterSection title={t("catalog.filter.price")}>
        <form onSubmit={handlePriceSubmit} className="flex flex-col gap-2.5">
          <div className="flex items-center gap-2">
            <label htmlFor={minPriceId} className="sr-only">
              {t("catalog.filter.priceMin")}
            </label>
            <Input
              id={minPriceId}
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              value={minText}
              onChange={(e) => setMinText(e.target.value)}
              placeholder={t("catalog.filter.priceMinShort")}
              disabled={disabled}
              className="min-w-0 bg-surface-lowest text-xs tabular-nums md:text-xs"
            />
            <span aria-hidden className="text-xs text-muted-foreground">–</span>
            <label htmlFor={maxPriceId} className="sr-only">
              {t("catalog.filter.priceMax")}
            </label>
            <Input
              id={maxPriceId}
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              value={maxText}
              onChange={(e) => setMaxText(e.target.value)}
              placeholder={t("catalog.filter.priceMaxShort")}
              disabled={disabled}
              className="min-w-0 bg-surface-lowest text-xs tabular-nums md:text-xs"
            />
          </div>
          <Button type="submit" variant="secondary" size="sm" disabled={disabled} className="w-full bg-surface-high text-xs hover:bg-surface-highest">
            {t("catalog.filter.priceApply")}
          </Button>
        </form>
      </FilterSection>

      {facets.sizes.length > 0 ? (
        <FilterSection title={t("catalog.filter.size")}>
          <div className="grid grid-cols-3 gap-2">
            {facets.sizes.map((size) => {
              const selected = filters.size.includes(size.slug);
              return (
                <button
                  key={size.slug}
                  type="button"
                  aria-pressed={selected}
                  disabled={disabled}
                  onClick={() => onToggleSize(size.slug)}
                  aria-label={`${size.label} (${size.count})`}
                  className={cn(
                    "flex min-h-11 items-center justify-between gap-1 rounded-lg px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 lg:min-h-9",
                    selected ? "bg-primary-soft text-primary-foreground" : "bg-surface-lowest text-foreground hover:bg-surface-high",
                  )}
                >
                  <span>{size.label}</span>
                  <span className={cn("text-[0.625rem] tabular-nums", selected ? "text-primary-foreground/80" : "text-muted-foreground")}>
                    {size.count}
                  </span>
                </button>
              );
            })}
          </div>
        </FilterSection>
      ) : null}

      {facets.colors.length > 0 ? (
        <FilterSection title={t("catalog.filter.color")}>
          <div className="grid grid-cols-2 gap-x-2.5 gap-y-1">
            {facets.colors.map((color) => {
              const selected = filters.color.includes(color.slug);
              return (
                <button
                  key={color.slug}
                  type="button"
                  aria-pressed={selected}
                  disabled={disabled}
                  onClick={() => onToggleColor(color.slug)}
                  className={cn(
                    "flex min-h-11 min-w-0 items-center gap-2 rounded-md text-left text-xs transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 lg:min-h-7",
                    selected ? "font-semibold text-brand" : "text-foreground hover:text-brand",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "size-4 shrink-0 rounded-full shadow-sm ring-1 ring-foreground/15",
                      selected && "ring-2 ring-brand ring-offset-2 ring-offset-surface",
                      !color.colorHex && "bg-muted",
                    )}
                    style={color.colorHex ? { backgroundColor: color.colorHex } : undefined}
                  />
                  <span className="truncate">{color.label}</span>
                </button>
              );
            })}
          </div>
        </FilterSection>
      ) : null}

      {facets.brands.length > 0 ? (
        <FilterSection title={t("catalog.filter.brand")}>
          <ul className="flex flex-col gap-0.5">
            {facets.brands.map((brand) => {
              const checkboxId = `${idPrefix}-brand-${brand.slug}`;
              const checked = filters.brand.includes(brand.slug);
              return (
                <li key={brand.slug}>
                  <label
                    htmlFor={checkboxId}
                    className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-md text-sm text-foreground transition-colors hover:text-brand lg:min-h-8"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Checkbox
                        id={checkboxId}
                        checked={checked}
                        disabled={disabled}
                        onCheckedChange={() => onToggleBrand(brand.slug)}
                      />
                      <span className="truncate">{brand.label}</span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </FilterSection>
      ) : null}
      <div className="flex flex-col gap-1 py-5 last:pb-0">
        <div className="flex min-h-11 items-center justify-between gap-3 lg:min-h-9">
          <label htmlFor={inStockId} className="cursor-pointer text-sm text-foreground">
            {t("catalog.filter.inStockOnly")}
          </label>
          <Switch
            id={inStockId}
            aria-label={t("catalog.filter.inStockOnly")}
            checked={filters.inStock}
            disabled={disabled}
            onCheckedChange={onToggleInStock}
          />
        </div>

        <div className="flex min-h-11 items-center justify-between gap-3 lg:min-h-9">
          <label htmlFor={onSaleId} className="cursor-pointer text-sm text-foreground">
            {t("catalog.filter.onSaleOnly")}
          </label>
          <Switch
            id={onSaleId}
            aria-label={t("catalog.filter.onSaleOnly")}
            checked={filters.onSale}
            disabled={disabled}
            onCheckedChange={onToggleOnSale}
          />
        </div>
      </div>

    </div>
  );
}

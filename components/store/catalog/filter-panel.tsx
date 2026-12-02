"use client";

import * as React from "react";
import Link from "next/link";
import ChevronDown from "lucide-react/icons/chevron-down";
import RotateCcw from "lucide-react/icons/rotate-ccw";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { rupeesToPaisa } from "@/shared/money";
import type { StorefrontFacets } from "@/shared/storefront";

export interface ActiveCatalogFilters {
  brand: string[];
  size: string[];
  color: string[];
  /** Minimum effective price in integer paisa. */
  min?: number;
  /** Maximum effective price in integer paisa. */
  max?: number;
  inStock: boolean;
}

export interface FilterPanelProps {
  /** Unique prefix per rendered copy (mobile sheet, tablet sidebar, desktop sidebar). */
  idPrefix: string;
  facets: StorefrontFacets;
  filters: ActiveCatalogFilters;
  hasActiveFilters: boolean;
  disabled?: boolean;
  /** Optional category slug filter (used on `/search` to filter by category instead of navigating). */
  selectedCategory?: string;
  onSelectCategory?: (slug: string | undefined) => void;
  onToggleBrand: (slug: string) => void;
  onToggleSize: (slug: string) => void;
  onToggleColor: (slug: string) => void;
  onApplyPrice: (minPaisa?: number, maxPaisa?: number) => void;
  onToggleInStock: (checked: boolean) => void;
  onClearAll: () => void;
}

function FilterSection({
  title,
  defaultOpen = true,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(defaultOpen);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="py-3 first:pt-0">
      <CollapsibleTrigger
        type="button"
        className="flex min-h-11 w-full items-center justify-between gap-2 text-left text-sm font-semibold text-foreground lg:min-h-8"
      >
        <span>{title}</span>
        <ChevronDown
          aria-hidden
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform duration-150",
            open && "rotate-180",
          )}
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-2.5">{children}</CollapsibleContent>
    </Collapsible>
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
  selectedCategory,
  onSelectCategory,
  onToggleBrand,
  onToggleSize,
  onToggleColor,
  onApplyPrice,
  onToggleInStock,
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

  const minPlaceholder =
    facets.priceRange.min > 0
      ? String(Math.floor(facets.priceRange.min / 100))
      : t("catalog.filter.priceMin");
  const maxPlaceholder =
    facets.priceRange.max > 0
      ? String(Math.ceil(facets.priceRange.max / 100))
      : t("catalog.filter.priceMax");

  const inStockId = `${idPrefix}-in-stock`;
  const minPriceId = `${idPrefix}-price-min`;
  const maxPriceId = `${idPrefix}-price-max`;

  return (
    <div className="flex flex-col divide-y divide-border" aria-disabled={disabled || undefined}>
      {hasActiveFilters ? (
        <div className="pb-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClearAll}
            disabled={disabled}
            className="w-full justify-start px-2 text-muted-foreground hover:text-foreground"
          >
            <RotateCcw aria-hidden className="size-3.5" />
            {t("catalog.clearFilters")}
          </Button>
        </div>
      ) : null}

      {facets.categories.length > 0 ? (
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
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <label htmlFor={minPriceId} className="text-xs text-muted-foreground">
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
                placeholder={minPlaceholder}
                disabled={disabled}
                className="tabular-nums"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={maxPriceId} className="text-xs text-muted-foreground">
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
                placeholder={maxPlaceholder}
                disabled={disabled}
                className="tabular-nums"
              />
            </div>
          </div>
          <Button type="submit" variant="secondary" size="sm" disabled={disabled} className="w-full">
            {t("catalog.filter.priceApply")}
          </Button>
        </form>
      </FilterSection>

      {facets.sizes.length > 0 ? (
        <FilterSection title={t("catalog.filter.size")}>
          <div className="flex flex-wrap gap-2">
            {facets.sizes.map((size) => {
              const selected = filters.size.includes(size.slug);
              return (
                <button
                  key={size.slug}
                  type="button"
                  aria-pressed={selected}
                  disabled={disabled}
                  onClick={() => onToggleSize(size.slug)}
                  className={cn(
                    "inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border px-3 text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 lg:min-h-9 lg:min-w-9",
                    selected
                      ? "border-primary bg-brand-soft font-medium text-brand-soft-foreground"
                      : "border-border bg-background text-foreground hover:bg-muted",
                  )}
                >
                  <span>{size.label}</span>
                  <span
                    className={cn(
                      "text-xs tabular-nums",
                      selected ? "text-brand-soft-foreground/80" : "text-muted-foreground",
                    )}
                  >
                    ({size.count})
                  </span>
                </button>
              );
            })}
          </div>
        </FilterSection>
      ) : null}

      {facets.colors.length > 0 ? (
        <FilterSection title={t("catalog.filter.color")}>
          <div className="flex flex-wrap gap-2">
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
                    "inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 lg:min-h-9",
                    selected
                      ? "border-primary bg-brand-soft font-medium text-brand-soft-foreground"
                      : "border-border bg-background text-foreground hover:bg-muted",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "size-3.5 shrink-0 rounded-full border border-foreground/20",
                      !color.colorHex && "bg-muted",
                    )}
                    style={color.colorHex ? { backgroundColor: color.colorHex } : undefined}
                  />
                  <span>{color.label}</span>
                  <span
                    className={cn(
                      "text-xs tabular-nums",
                      selected ? "text-brand-soft-foreground/80" : "text-muted-foreground",
                    )}
                  >
                    ({color.count})
                  </span>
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
                    className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg px-1 text-sm text-foreground transition-colors hover:bg-muted/60 lg:min-h-8"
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
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {brand.count}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </FilterSection>
      ) : null}

      <div className="pt-3">
        <div className="flex min-h-11 items-center justify-between gap-3 lg:min-h-9">
          <label htmlFor={inStockId} className="cursor-pointer text-sm font-medium text-foreground">
            {t("catalog.filter.inStockOnly")}
            <span className="ml-1.5 text-xs font-normal text-muted-foreground tabular-nums">
              ({facets.inStockCount})
            </span>
          </label>
          <Switch
            id={inStockId}
            checked={filters.inStock}
            disabled={disabled}
            onCheckedChange={onToggleInStock}
          />
        </div>
      </div>
    </div>
  );
}

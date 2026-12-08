"use client";

import * as React from "react";
import Search from "lucide-react/icons/search";
import SlidersHorizontal from "lucide-react/icons/sliders-horizontal";
import X from "lucide-react/icons/x";
import { useUrlFilters } from "@/components/admin/catalog/use-url-filters";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useCloseOnBack } from "@/client/use-close-on-back";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import {
  CUSTOMER_ORDER_GROUPS,
  CUSTOMER_ORDER_PERIODS,
  CUSTOMER_ORDER_SORTS,
  type CustomerOrdersResult,
} from "@/shared/account";
import { PAYMENT_METHODS, type PaymentMethod } from "@/shared/settings";
import type { OrderListFilters } from "./account-api";

const SEARCH_DEBOUNCE_MS = 300;
const SEARCH_MAX_LENGTH = 100;
const ALL = "all";

export function paymentMethodLabel(method: PaymentMethod): string {
  return t(`orders.server.payment.${method}`);
}

function oneOf<T extends string>(options: readonly T[], value: string): T | undefined {
  return options.find((option) => option === value);
}

/**
 * Search, filters and page of My orders, kept in the query string so Back from an order
 * returns to the same list. Unknown values in the address are ignored.
 */
export function useOrderFilters() {
  const url = useUrlFilters({ q: "", status: "", period: "", payment: "", sort: "newest" });
  const { values } = url;

  const filters: OrderListFilters = {
    q: values.q.trim().slice(0, SEARCH_MAX_LENGTH) || undefined,
    status: oneOf(CUSTOMER_ORDER_GROUPS, values.status),
    period: oneOf(CUSTOMER_ORDER_PERIODS, values.period),
    payment: oneOf(PAYMENT_METHODS, values.payment),
    sort: oneOf(CUSTOMER_ORDER_SORTS, values.sort),
  };
  const page = Math.max(1, Math.trunc(Number(values.page)) || 1);

  // The debounced search runs later, so it must write over the latest values, not stale ones.
  const setRef = React.useRef(url.set);
  React.useLayoutEffect(() => {
    setRef.current = url.set;
  });

  const [search, setSearch] = React.useState(values.q);
  const [seenQuery, setSeenQuery] = React.useState(values.q);
  // The address changed under the input (Back, sidebar link, Clear filters): show its search.
  if (seenQuery !== values.q) {
    setSeenQuery(values.q);
    if (search.trim() !== values.q) setSearch(values.q);
  }

  React.useEffect(() => {
    const term = search.trim();
    if (term === values.q) return;
    const timer = window.setTimeout(() => setRef.current({ q: term }), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [search, values.q]);

  return {
    filters,
    page,
    search,
    setSearch,
    /** Applies a typed search at once (Enter, or before the filter sheet takes a history entry). */
    flushSearch: () => {
      const term = search.trim();
      if (term !== values.q) url.set({ q: term });
    },
    /** Every filter change goes back to page 1. */
    set: url.set,
    setPage: (next: number) => url.set({ page: String(next) }),
    clear: () => {
      setSearch("");
      url.reset();
    },
    /** Anything that narrows the list. */
    isFiltered: Boolean(filters.q || filters.status || filters.period || filters.payment),
    /** Anything "Clear filters" would undo, sort included. */
    canClear: url.active,
  };
}

export type OrderFiltersState = ReturnType<typeof useOrderFilters>;

export function OrderFilterBar({
  state,
  counts,
}: {
  state: OrderFiltersState;
  counts: CustomerOrdersResult["counts"] | undefined;
}) {
  const { filters, search, setSearch, flushSearch, set, clear, canClear } = state;
  const sheetFilterCount = (filters.period ? 1 : 0) + (filters.payment ? 1 : 0);

  const chips: Array<{ key: "period" | "payment"; label: string }> = [];
  if (filters.period) chips.push({ key: "period", label: t(`account.orders.filters.period.${filters.period}`) });
  if (filters.payment) chips.push({ key: "payment", label: paymentMethodLabel(filters.payment) });

  const sortSelect = (className: string) => (
    <Select value={filters.sort ?? "newest"} onValueChange={(value) => set({ sort: value })}>
      <SelectTrigger aria-label={t("account.orders.filters.sort")} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {CUSTOMER_ORDER_SORTS.map((option) => (
          <SelectItem key={option} value={option}>
            {t(`account.orders.filters.sort.${option}`)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {/* Search (all sizes) with the inline selects from lg */}
      <div className="lg:order-2 lg:flex lg:flex-wrap lg:items-center lg:gap-3 lg:rounded-xl lg:bg-card lg:p-4 lg:shadow-card">
        <form
          role="search"
          className="lg:min-w-56 lg:flex-1"
          onSubmit={(event) => {
            event.preventDefault();
            flushSearch();
          }}
        >
          <InputGroup>
            <InputGroupAddon>
              <Search aria-hidden />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              enterKeyHint="search"
              maxLength={SEARCH_MAX_LENGTH}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label={t("account.orders.filters.search")}
              placeholder={t("account.orders.filters.searchPlaceholder")}
            />
          </InputGroup>
        </form>

        <div className="hidden lg:flex lg:flex-wrap lg:items-center lg:gap-3">
          <Select
            value={filters.period ?? ALL}
            onValueChange={(value) => set({ period: value === ALL ? "" : value })}
          >
            <SelectTrigger aria-label={t("account.orders.filters.period")} className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[ALL, ...CUSTOMER_ORDER_PERIODS].map((option) => (
                <SelectItem key={option} value={option}>
                  {t(`account.orders.filters.period.${option as "all"}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={filters.payment ?? ALL}
            onValueChange={(value) => set({ payment: value === ALL ? "" : value })}
          >
            <SelectTrigger aria-label={t("account.orders.filters.payment")} className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t("account.orders.filters.payment.all")}</SelectItem>
              {PAYMENT_METHODS.map((method) => (
                <SelectItem key={method} value={method}>
                  {paymentMethodLabel(method)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {sortSelect("w-36")}
          {canClear ? (
            <Button type="button" variant="ghost" className="text-brand hover:text-brand" onClick={clear}>
              {t("account.orders.filters.clear")}
            </Button>
          ) : null}
        </div>
      </div>

      <StatusTabs active={filters.status} counts={counts} onSelect={(status) => set({ status })} />

      {/* Below lg: filter sheet and sort, then the removable chips */}
      <div className="flex items-center justify-between gap-3 lg:hidden">
        <FilterSheet state={state} count={sheetFilterCount} />
        {sortSelect("min-w-36 font-medium")}
      </div>
      {chips.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 lg:hidden">
          {chips.map((chip) => (
            <Button
              key={chip.key}
              type="button"
              variant="outline"
              className="rounded-full"
              aria-label={t("account.orders.filters.remove", { label: chip.label })}
              onClick={() => set({ [chip.key]: "" })}
            >
              {chip.label}
              <X aria-hidden className="text-muted-foreground" />
            </Button>
          ))}
          <Button type="button" variant="ghost" className="text-brand hover:text-brand" onClick={clear}>
            {t("account.orders.filters.clearAll")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

// One row of status tabs with counts; it scrolls sideways on narrow screens.
function StatusTabs({
  active,
  counts,
  onSelect,
}: {
  active: OrderListFilters["status"];
  counts: CustomerOrdersResult["counts"] | undefined;
  onSelect: (status: string) => void;
}) {
  const rowRef = React.useRef<HTMLDivElement>(null);
  // Bring the chosen tab into view, also when the page is restored from its address.
  React.useEffect(() => {
    const row = rowRef.current;
    const tab = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!row || !tab) return;
    row.scrollLeft = tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
  }, [active, counts]);

  return (
    <div
      ref={rowRef}
      role="group"
      aria-label={t("account.orders.filters.status")}
      className="relative -mx-4 flex gap-2 overflow-x-auto px-4 py-1 sm:-mx-6 sm:px-6 lg:order-1 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0"
    >
      {[ALL, ...CUSTOMER_ORDER_GROUPS].map((option) => {
        const key = option as "all" | (typeof CUSTOMER_ORDER_GROUPS)[number];
        const selected = (active ?? ALL) === key;
        const label = t(`account.orders.filters.status.${key}`);
        return (
          <Button
            key={key}
            type="button"
            variant={selected ? "default" : "outline"}
            aria-pressed={selected}
            className={cn("rounded-full tabular-nums lg:text-xs", selected ? null : "text-muted-foreground")}
            onClick={() => onSelect(key === ALL ? "" : key)}
          >
            {counts ? t("account.orders.filters.statusCount", { label, count: counts[key] }) : label}
          </Button>
        );
      })}
    </div>
  );
}

const choiceClass =
  "w-full rounded-xl text-foreground data-[state=on]:border-brand data-[state=on]:bg-brand-container data-[state=on]:text-brand-container-foreground";

// Period and payment on phones and tablets. Choices are a draft until "Apply filters".
function FilterSheet({ state, count }: { state: OrderFiltersState; count: number }) {
  const { filters, set, flushSearch } = state;
  const [open, setOpen] = React.useState(false);
  const [period, setPeriod] = React.useState(ALL);
  const [payment, setPayment] = React.useState(ALL);
  useCloseOnBack(open, () => setOpen(false));

  const handleOpenChange = (next: boolean) => {
    if (next) {
      flushSearch();
      setPeriod(filters.period ?? ALL);
      setPayment(filters.payment ?? ALL);
    }
    setOpen(next);
  };

  const apply = () => {
    const commit = () => set({ period: period === ALL ? "" : period, payment: payment === ALL ? "" : payment });
    // The open sheet owns a history entry (useCloseOnBack). Write the address only after that
    // entry is gone, so the page's own entry carries the filters.
    const entry = window.history.state as { zwOverlay?: number } | null;
    if (entry?.zwOverlay === undefined) commit();
    else window.addEventListener("popstate", commit, { once: true });
    setOpen(false);
  };

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetTrigger asChild>
        <Button type="button" variant="outline">
          <SlidersHorizontal aria-hidden />
          {count > 0 ? t("account.orders.filters.openCount", { count }) : t("account.orders.filters.open")}
        </Button>
      </SheetTrigger>
      <SheetContent side="bottom" className="mx-auto flex max-h-[85dvh] max-w-lg flex-col gap-0 rounded-t-2xl p-0">
        <SheetHeader className="border-b px-4 py-4 text-left">
          <SheetTitle>{t("account.orders.filters.open")}</SheetTitle>
          <SheetDescription className="sr-only">{t("account.orders.filters.sheetHint")}</SheetDescription>
        </SheetHeader>
        <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-4 py-4">
          <div className="flex flex-col gap-2.5">
            <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              {t("account.orders.filters.period")}
            </p>
            <ToggleGroup
              type="single"
              variant="outline"
              aria-label={t("account.orders.filters.period")}
              value={period}
              // Tapping the chosen option again would clear it; keep one always chosen.
              onValueChange={(value) => value && setPeriod(value)}
              className="grid w-full grid-cols-2"
            >
              {[ALL, ...CUSTOMER_ORDER_PERIODS].map((option) => (
                <ToggleGroupItem key={option} value={option} className={choiceClass}>
                  {t(`account.orders.filters.period.${option as "all"}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
          <div className="flex flex-col gap-2.5">
            <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              {t("account.orders.filters.payment")}
            </p>
            <ToggleGroup
              type="single"
              variant="outline"
              aria-label={t("account.orders.filters.payment")}
              value={payment}
              onValueChange={(value) => value && setPayment(value)}
              className="grid w-full grid-cols-1"
            >
              <ToggleGroupItem value={ALL} className={choiceClass}>
                {t("account.orders.filters.payment.all")}
              </ToggleGroupItem>
              {PAYMENT_METHODS.map((method) => (
                <ToggleGroupItem key={method} value={method} className={choiceClass}>
                  {paymentMethodLabel(method)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        </div>
        <SheetFooter className="grid grid-cols-2 gap-3 border-t px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setPeriod(ALL);
              setPayment(ALL);
            }}
          >
            {t("account.orders.filters.reset")}
          </Button>
          <Button type="button" onClick={apply}>
            {t("account.orders.filters.apply")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

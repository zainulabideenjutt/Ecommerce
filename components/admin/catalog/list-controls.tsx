"use client";

import Search from "lucide-react/icons/search";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";

// Toolbar and footer parts shared by the small catalog lists (tags, brands, low stock).

export interface Option {
  value: string;
  label: string;
}

export function ListSearch({ label, value, onChange, className }: { label: string; value: string; onChange: (v: string) => void; className?: string }) {
  return (
    <InputGroup className={className}>
      <InputGroupAddon>
        <Search />
      </InputGroupAddon>
      <InputGroupInput type="search" aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="off" enterKeyHint="search" />
    </InputGroup>
  );
}

export function SegmentedFilter({ label, value, options, onChange }: { label: string; value: string; options: Option[]; onChange: (v: string) => void }) {
  return (
    <ToggleGroup type="single" spacing={1} aria-label={label} value={value} onValueChange={(v) => v && onChange(v)} className="w-full shrink-0 rounded-lg bg-surface-mid p-1 sm:w-fit">
      {options.map((o) => (
        <ToggleGroupItem
          key={o.value}
          value={o.value}
          className="h-auto min-h-11 flex-auto rounded-md px-2 text-center leading-tight whitespace-normal text-muted-foreground data-[state=on]:bg-surface-lowest data-[state=on]:text-foreground data-[state=on]:shadow-card sm:flex-none sm:px-3 sm:whitespace-nowrap lg:min-h-8"
        >
          {o.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

export function FilterSelect({ label, value, options, onChange, className }: { label: string; value: string; options: Option[]; onChange: (v: string) => void; className?: string }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className={cn("w-full", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** "3 products"; a link to the filtered product list when there is something to see and the staff may open it. */
export function ProductCountPill({ count, href }: { count: number; href?: string }) {
  const badge = (
    <Badge variant={count > 0 ? "brand" : "secondary"} className={cn("tabular-nums", count > 0 && "bg-brand-container text-brand-container-foreground")}>
      {count === 1 ? t("catalogList.productsOne") : t("catalogList.productsMany", { count })}
    </Badge>
  );
  if (!href || count === 0) return badge;
  return (
    <Link href={href} className="inline-flex min-h-11 min-w-11 shrink-0 items-center rounded-full underline-offset-2 hover:underline lg:min-h-0 lg:min-w-0">
      {badge}
    </Link>
  );
}

export function ListPager({
  label,
  summary,
  page,
  pages,
  onPage,
}: {
  label: string;
  summary: string;
  page: number;
  pages: number;
  onPage: (page: number) => void;
}) {
  // Five numbers around the current page at most, so the row fits a phone.
  const first = Math.max(1, Math.min(page - 2, pages - 4));
  const numbers = Array.from({ length: Math.min(5, pages) }, (_, i) => first + i);
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl bg-surface p-3 sm:flex-row sm:justify-between">
      <p className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
        {summary}
      </p>
      {pages > 1 ? (
        <nav aria-label={label} className="flex flex-wrap items-center justify-center gap-1">
          <Button type="button" variant="ghost" size="sm" className="bg-surface-lowest shadow-card" disabled={page === 1} onClick={() => onPage(page - 1)}>
            {t("catalogList.previous")}
          </Button>
          {numbers.map((n) => (
            <Button
              key={n}
              type="button"
              variant={n === page ? "default" : "ghost"}
              size="icon-sm"
              className={cn("tabular-nums", n !== page && "bg-surface-lowest shadow-card")}
              aria-current={n === page ? "page" : undefined}
              aria-label={t("catalogList.pageNumber", { page: n })}
              onClick={() => onPage(n)}
            >
              {n}
            </Button>
          ))}
          <Button type="button" variant="ghost" size="sm" className="bg-surface-lowest shadow-card" disabled={page === pages} onClick={() => onPage(page + 1)}>
            {t("catalogList.next")}
          </Button>
        </nav>
      ) : null}
    </div>
  );
}

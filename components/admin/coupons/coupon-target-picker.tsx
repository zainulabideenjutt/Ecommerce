"use client";

import ChevronsUpDown from "lucide-react/icons/chevrons-up-down";
import X from "lucide-react/icons/x";
import { useEffect, useMemo, useState } from "react";
import { adminFetch } from "@/client/admin-api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { COUPON_COPY } from "./coupon-helpers";

export interface TargetOption {
  id: number;
  name: string;
}

export function CouponTargetPicker({
  id,
  mode,
  label,
  initialOptions,
  value,
  onChange,
  errors,
}: {
  id: string;
  mode: "products" | "categories";
  label: string;
  initialOptions: TargetOption[];
  value: number[];
  onChange: (ids: number[]) => void;
  errors?: Array<string | { message?: string } | undefined>;
}) {
  const [options, setOptions] = useState<TargetOption[]>(initialOptions);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    setOptions((prev) => {
      const map = new Map<number, TargetOption>();
      for (const item of prev) map.set(item.id, item);
      for (const item of initialOptions) map.set(item.id, item);
      return Array.from(map.values());
    });
  }, [initialOptions]);

  useEffect(() => {
    if (mode !== "products" || !open) return;
    const q = query.trim();
    if (q.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void adminFetch<{ items: Array<{ id: number; name: string }> }>(
        `/products?q=${encodeURIComponent(q)}&pageSize=25`,
      )
        .then((res) => {
          if (cancelled) return;
          setOptions((prev) => {
            const map = new Map<number, TargetOption>();
            for (const item of prev) map.set(item.id, item);
            for (const p of res.items) map.set(p.id, { id: p.id, name: p.name });
            return Array.from(map.values());
          });
        })
        .catch(() => undefined);
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mode, open, query]);

  const optionById = useMemo(() => new Map(options.map((o) => [o.id, o])), [options]);
  const chosen = value.map((v) => optionById.get(v) ?? { id: v, name: `#${v}` });
  const available = options.filter((o) => !value.includes(o.id));
  const issues = (errors ?? [])
    .map((e) => (typeof e === "string" ? { message: e } : e))
    .filter((e): e is { message: string } => Boolean(e?.message));
  const invalid = issues.length > 0;

  return (
    <Field data-invalid={invalid || undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {chosen.length > 0 ? (
        <ul aria-label={label} className="flex flex-wrap gap-1.5">
          {chosen.map((item) => (
            <li key={item.id}>
              <Badge variant="secondary" className="h-7 gap-0.5 pr-0.5 pl-2.5 text-sm">
                {item.name}
                <button
                  type="button"
                  aria-label={COUPON_COPY.removeTargetAria.replace("{name}", item.name)}
                  onClick={() => onChange(value.filter((x) => x !== item.id))}
                  className="relative ml-0.5 inline-flex size-6 items-center justify-center rounded-full text-muted-foreground after:absolute after:-inset-2.5 hover:bg-background hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              </Badge>
            </li>
          ))}
        </ul>
      ) : null}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-invalid={invalid || undefined}
            className="w-full justify-between font-normal text-muted-foreground"
          >
            {mode === "products" ? COUPON_COPY.chooseProductsPlaceholder : COUPON_COPY.chooseCategoriesPlaceholder}
            <ChevronsUpDown className="opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-(--radix-popover-trigger-width) p-0" align="start">
          <Command>
            <CommandInput
              placeholder={
                mode === "products" ? COUPON_COPY.searchProductsPlaceholder : COUPON_COPY.searchCategoriesPlaceholder
              }
              value={query}
              onValueChange={setQuery}
            />
            <CommandList>
              <CommandEmpty>
                {mode === "products" ? COUPON_COPY.noProductsMatch : COUPON_COPY.noCategoriesMatch}
              </CommandEmpty>
              <CommandGroup>
                {available.map((item) => (
                  <CommandItem
                    key={item.id}
                    value={`${item.name} ${item.id}`}
                    onSelect={() => {
                      onChange([...value, item.id]);
                      setQuery("");
                    }}
                  >
                    {item.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {invalid ? <FieldError id={`${id}-error`} role="alert" errors={issues.slice(0, 1)} /> : null}
    </Field>
  );
}

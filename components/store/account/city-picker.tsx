"use client";

import * as React from "react";
import Check from "lucide-react/icons/check";
import ChevronsUpDown from "lucide-react/icons/chevrons-up-down";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { t } from "@/i18n";
import type { StoreCity } from "@/shared/orders";

export function CityPicker({
  id,
  cities,
  failed,
  value,
  invalid,
  disabled = false,
  onChange,
}: {
  id: string;
  cities: StoreCity[] | null;
  failed: boolean;
  value: number | null;
  invalid: boolean;
  disabled?: boolean;
  onChange: (id: number) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const selected = cities?.find((c) => c.id === value) ?? null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          disabled={disabled || !cities}
          className="h-11 w-full justify-between border-transparent bg-field font-normal transition-colors hover:bg-surface-mid aria-expanded:bg-surface-mid aria-invalid:border-destructive lg:h-9"
        >
          <span className={selected ? "truncate" : "truncate text-muted-foreground"}>
            {selected
              ? `${selected.name}, ${selected.province}`
              : failed
                ? t("checkout.field.cityFailed")
                : cities
                  ? t("checkout.field.cityPlaceholder")
                  : t("checkout.field.cityLoading")}
          </span>
          <ChevronsUpDown aria-hidden className="size-4 shrink-0 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
        <Command>
          <CommandInput placeholder={t("checkout.field.citySearch")} />
          <CommandList>
            <CommandEmpty>{t("checkout.field.cityEmpty")}</CommandEmpty>
            <CommandGroup>
              {(cities ?? []).map((city) => (
                <CommandItem
                  key={city.id}
                  value={`${city.name} ${city.province}`}
                  onSelect={() => {
                    onChange(city.id);
                    setOpen(false);
                  }}
                >
                  <Check aria-hidden className={city.id === value ? "size-4" : "size-4 opacity-0"} />
                  <span className="flex-1">{city.name}</span>
                  <span aria-hidden className="text-xs text-muted-foreground">
                    {city.province}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

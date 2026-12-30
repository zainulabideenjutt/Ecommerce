"use client";

import * as React from "react";
import Search from "lucide-react/icons/search";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { cn } from "@/lib/utils";

export interface SearchAutocompleteProps {
  idPrefix: string;
  label: string;
  placeholder: string;
  action?: string;
  className?: string;
  /** Size and shape of the field itself. */
  groupClassName?: string;
}

const LazySearchAutocompleteInteractive = React.lazy(() =>
  import("./search-autocomplete-interactive").then((m) => ({
    default: m.SearchAutocompleteInteractive,
  })),
);

// Lean header search shell: keeps native GET <form action="/search"> on initial load and
// lazily mounts the interactive autocomplete dropdown only when the shopper engages the input (FR-3.2).
export function SearchAutocomplete({
  idPrefix,
  label,
  placeholder,
  action = "/search",
  className,
  groupClassName,
}: SearchAutocompleteProps) {
  const [engaged, setEngaged] = React.useState(false);
  const [shouldFocus, setShouldFocus] = React.useState(false);
  const [draft, setDraft] = React.useState("");

  const shell = (
    <div className={cn("relative w-full", className)}>
      <form action={action} method="get" role="search" className="w-full">
        <InputGroup className={cn("h-11 bg-surface lg:h-11", groupClassName)}>
          <InputGroupAddon>
            <Search aria-hidden />
          </InputGroupAddon>
          <InputGroupInput
            id={`${idPrefix}-input`}
            type="search"
            role="combobox"
            name="q"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setShouldFocus(true);
              setEngaged(true);
            }}
            onFocus={() => {
              setShouldFocus(true);
              setEngaged(true);
            }}
            onBlur={() => setShouldFocus(false)}
            aria-label={label}
            aria-autocomplete="list"
            aria-expanded={false}
            placeholder={placeholder}
            enterKeyHint="search"
            autoComplete="off"
            className="[&::-webkit-search-cancel-button]:appearance-none"
          />
        </InputGroup>
      </form>
    </div>
  );

  if (!engaged) return shell;

  return (
    <React.Suspense fallback={shell}>
      <LazySearchAutocompleteInteractive
        idPrefix={idPrefix}
        label={label}
        placeholder={placeholder}
        action={action}
        className={className}
        groupClassName={groupClassName}
        initialValue={draft}
        autoFocus={shouldFocus}
      />
    </React.Suspense>
  );
}

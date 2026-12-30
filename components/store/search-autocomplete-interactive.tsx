"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import ArrowRight from "lucide-react/icons/arrow-right";
import LoaderCircle from "lucide-react/icons/loader-circle";
import Package from "lucide-react/icons/package";
import Search from "lucide-react/icons/search";
import X from "lucide-react/icons/x";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { t } from "@/i18n/store";
import { cn } from "@/lib/utils";
import { formatPKR } from "@/shared/money";
import type { SearchSuggestionItem, StorefrontSuggestResult } from "@/shared/storefront";
import type { SearchAutocompleteProps } from "./search-autocomplete";

const DEBOUNCE_MS = 180;
const MIN_QUERY_LENGTH = 2;
const MAX_SUGGESTIONS = 8;
const SKELETON_ROWS = [0, 1, 2] as const;

export interface SearchAutocompleteInteractiveProps extends SearchAutocompleteProps {
  initialValue?: string;
  autoFocus?: boolean;
}

export function SearchAutocompleteInteractive({
  idPrefix,
  label,
  placeholder,
  action = "/search",
  className,
  groupClassName,
  initialValue = "",
  autoFocus = false,
}: SearchAutocompleteInteractiveProps) {
  const router = useRouter();
  const pathname = usePathname();

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const prevPathnameRef = useRef(pathname);

  const [value, setValue] = useState(initialValue);
  const [open, setOpen] = useState(() => initialValue.trim().length >= MIN_QUERY_LENGTH);
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<SearchSuggestionItem[]>([]);
  const [fetchedQuery, setFetchedQuery] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);

  const trimmed = value.trim();
  const hasMinChars = trimmed.length >= MIN_QUERY_LENGTH;
  const showDropdown = open && hasMinChars;
  const isPending = loading || (hasMinChars && fetchedQuery !== trimmed);
  const showSkeleton = isPending && suggestions.length === 0;
  const showEmpty = !isPending && fetchedQuery === trimmed && suggestions.length === 0;

  const inputId = `${idPrefix}-input`;
  const listboxId = `${idPrefix}-listbox`;
  const activeOptionId =
    showDropdown && activeIndex >= 0 && activeIndex < suggestions.length
      ? `${idPrefix}-option-${activeIndex}`
      : undefined;

  const cancelPendingRequest = () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  };

  const closeDropdown = () => {
    setOpen(false);
    setActiveIndex(-1);
  };

  // Restore focus & caret position after lazy-mounting from the shell input.
  useEffect(() => {
    if (!autoFocus) return;
    const input = inputRef.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    const len = input.value.length;
    try {
      input.setSelectionRange(len, len);
    } catch {
      // Ignore browsers that reject setSelectionRange on search inputs.
    }
  }, [autoFocus]);

  // Close dropdown whenever route changes.
  useEffect(() => {
    if (prevPathnameRef.current !== pathname) {
      prevPathnameRef.current = pathname;
      setOpen(false);
      setActiveIndex(-1);
    }
  }, [pathname]);

  // Abort pending timers/requests on unmount.
  useEffect(() => {
    return () => cancelPendingRequest();
  }, []);

  // Debounced suggestion fetch when trimmed query has at least 2 characters.
  useEffect(() => {
    cancelPendingRequest();

    if (!hasMinChars) {
      setLoading(false);
      setSuggestions([]);
      setFetchedQuery(null);
      setActiveIndex(-1);
      setOpen(false);
      return;
    }

    if (fetchedQuery === trimmed) {
      setLoading(false);
      return;
    }

    setLoading(true);
    debounceTimerRef.current = window.setTimeout(async () => {
      debounceTimerRef.current = null;
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch(`/api/search/suggest?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
          headers: { Accept: "application/json" },
        });
        if (!res.ok) {
          throw new Error(`Suggest request failed with ${res.status}`);
        }
        const data = (await res.json()) as StorefrontSuggestResult;
        if (controller.signal.aborted) return;

        const items = Array.isArray(data.suggestions) ? data.suggestions.slice(0, MAX_SUGGESTIONS) : [];
        setSuggestions(items);
        setFetchedQuery(trimmed);
        setActiveIndex(-1);
        setLoading(false);
      } catch (err) {
        if (controller.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) {
          return;
        }
        setSuggestions([]);
        setFetchedQuery(trimmed);
        setActiveIndex(-1);
        setLoading(false);
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    }, DEBOUNCE_MS);

    return () => {
      cancelPendingRequest();
    };
  }, [trimmed, hasMinChars, fetchedQuery]);

  // Close on outside pointerdown.
  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        closeDropdown();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [open]);

  // Keep active keyboard selection scrolled into view inside the listbox.
  useEffect(() => {
    if (!activeOptionId) return;
    document.getElementById(activeOptionId)?.scrollIntoView({ block: "nearest" });
  }, [activeOptionId]);

  const handleChange = (nextValue: string) => {
    setValue(nextValue);
    setActiveIndex(-1);
    if (nextValue.trim().length >= MIN_QUERY_LENGTH) {
      setOpen(true);
    } else {
      setOpen(false);
    }
  };

  const handleFocus = () => {
    if (hasMinChars) {
      setOpen(true);
    }
  };

  const handleClear = () => {
    cancelPendingRequest();
    setValue("");
    setSuggestions([]);
    setFetchedQuery(null);
    setLoading(false);
    setActiveIndex(-1);
    setOpen(false);
    inputRef.current?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        closeDropdown();
        inputRef.current?.focus();
      }
      return;
    }

    if (!showDropdown || suggestions.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev < suggestions.length - 1 ? prev + 1 : -1));
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (prev <= -1 ? suggestions.length - 1 : prev - 1));
      return;
    }

    if (event.key === "Enter" && activeIndex >= 0 && activeIndex < suggestions.length) {
      const selected = suggestions[activeIndex];
      if (!selected) return;
      event.preventDefault();
      cancelPendingRequest();
      closeDropdown();
      router.push(`/${selected.categorySlug}/${selected.slug}`);
    }
  };

  const handleSubmit = () => {
    cancelPendingRequest();
    closeDropdown();
  };

  const viewAllHref = `${action}?q=${encodeURIComponent(trimmed)}`;

  return (
    <div ref={containerRef} className={cn("relative w-full", className)}>
      <form action={action} method="get" role="search" onSubmit={handleSubmit} className="w-full">
        <InputGroup className={cn("h-11 bg-surface lg:h-11", groupClassName)}>
          <InputGroupAddon>
            {isPending && hasMinChars ? (
              <LoaderCircle aria-hidden className="animate-spin text-muted-foreground" />
            ) : (
              <Search aria-hidden />
            )}
          </InputGroupAddon>
          <InputGroupInput
            ref={inputRef}
            id={inputId}
            type="search"
            role="combobox"
            name="q"
            value={value}
            onChange={(event) => handleChange(event.target.value)}
            onFocus={handleFocus}
            onKeyDown={handleKeyDown}
            aria-label={label}
            aria-autocomplete="list"
            aria-expanded={showDropdown}
            aria-controls={showDropdown ? listboxId : undefined}
            aria-activedescendant={activeOptionId}
            placeholder={placeholder}
            enterKeyHint="search"
            autoComplete="off"
            className="[&::-webkit-search-cancel-button]:appearance-none"
          />
          {value.length > 0 ? (
            <InputGroupAddon align="inline-end" className="p-0 has-[>button]:mr-0">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={handleClear}
                aria-label={t("search.clear")}
                className="size-11 shrink-0 rounded-none rounded-e-[calc(var(--radius)-1px)] text-muted-foreground hover:bg-transparent hover:text-foreground lg:size-11"
              >
                <X aria-hidden className="size-4" />
              </Button>
            </InputGroupAddon>
          ) : null}
        </InputGroup>
      </form>

      {showDropdown ? (
        <div className="absolute inset-x-0 top-full z-50 mt-1.5 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-lg">
          {showSkeleton ? (
            <div className="space-y-1 p-1.5" aria-busy="true">
              <p className="sr-only">{t("search.suggest.loading")}</p>
              {SKELETON_ROWS.map((row) => (
                <div key={row} className="flex min-h-11 items-center gap-3 rounded-lg px-2.5 py-2">
                  <Skeleton className="h-[50px] w-[40px] shrink-0 rounded-md" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <Skeleton className="h-3.5 w-3/4" />
                    <Skeleton className="h-3 w-1/3" />
                  </div>
                  <Skeleton className="h-4 w-16 shrink-0" />
                </div>
              ))}
            </div>
          ) : suggestions.length > 0 ? (
            <>
              <div
                id={listboxId}
                role="listbox"
                aria-label={t("search.suggest.label")}
                aria-busy={isPending || undefined}
                className={cn(
                  "max-h-[min(65vh,26rem)] overflow-y-auto p-1.5 transition-opacity",
                  isPending && "opacity-70",
                )}
              >
                {suggestions.map((item, index) => {
                  const isActive = index === activeIndex;
                  const optionId = `${idPrefix}-option-${index}`;
                  const href = `/${item.categorySlug}/${item.slug}`;

                  return (
                    <Link
                      key={item.id}
                      id={optionId}
                      role="option"
                      aria-selected={isActive}
                      tabIndex={-1}
                      href={href}
                      prefetch={false}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => {
                        cancelPendingRequest();
                        closeDropdown();
                      }}
                      className={cn(
                        "flex min-h-11 w-full items-center gap-3 rounded-lg px-2.5 py-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        isActive ? "bg-accent text-accent-foreground" : "hover:bg-accent/70",
                      )}
                    >
                      <div className="h-[50px] w-[40px] shrink-0 overflow-hidden rounded-md border border-border/60 bg-muted">
                        {item.image ? (
                          <img
                            src={item.image.src}
                            srcSet={item.image.srcSet}
                            sizes="40px"
                            alt=""
                            width={40}
                            height={50}
                            loading="lazy"
                            decoding="async"
                            className={cn("h-full w-full object-cover", !item.inStock && "opacity-70")}
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-muted-foreground/60">
                            <Package aria-hidden className="size-4 stroke-[1.5]" />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">{item.name}</p>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">{item.categoryName}</p>
                      </div>

                      <div className="flex shrink-0 flex-col items-end gap-0.5 text-end tabular-nums">
                        {item.onSale ? (
                          <>
                            <span className="text-sm font-semibold text-sale">
                              {formatPKR(item.effectivePrice)}
                            </span>
                            <s className="text-xs text-muted-foreground">{formatPKR(item.listPrice)}</s>
                          </>
                        ) : (
                          <span className="text-sm font-semibold text-foreground">
                            {formatPKR(item.effectivePrice)}
                          </span>
                        )}
                        {!item.inStock ? (
                          <Badge variant="destructive" className="h-4.5 px-1.5 text-[0.6875rem]">
                            {t("catalog.badge.outOfStock")}
                          </Badge>
                        ) : null}
                      </div>
                    </Link>
                  );
                })}
              </div>

              <div className="border-t border-border/80 bg-muted/30 p-1.5">
                <Link
                  href={viewAllHref}
                  prefetch={false}
                  onClick={() => {
                    cancelPendingRequest();
                    closeDropdown();
                  }}
                  className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 text-sm font-medium text-brand transition-colors hover:bg-brand-soft hover:text-brand-soft-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="truncate">{t("search.suggest.viewAll", { query: trimmed })}</span>
                  <ArrowRight aria-hidden className="size-4 shrink-0" />
                </Link>
              </div>
            </>
          ) : showEmpty ? (
            <>
              <div className="px-4 py-4 text-center">
                <p className="text-sm text-muted-foreground">
                  {t("search.suggest.noMatches", { query: trimmed })}
                </p>
              </div>
              <div className="border-t border-border/80 bg-muted/30 p-1.5">
                <Link
                  href={viewAllHref}
                  prefetch={false}
                  onClick={() => {
                    cancelPendingRequest();
                    closeDropdown();
                  }}
                  className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 text-sm font-medium text-brand transition-colors hover:bg-brand-soft hover:text-brand-soft-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="truncate">{t("search.suggest.viewAll", { query: trimmed })}</span>
                  <ArrowRight aria-hidden className="size-4 shrink-0" />
                </Link>
              </div>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

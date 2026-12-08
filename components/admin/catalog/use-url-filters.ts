"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";

// List filters kept in the query string, so Back from an edit page returns to the same view.
// They are written with replaceState: no server round-trip while typing.
export function useUrlFilters<K extends string>(defaults: Record<K, string>) {
  type Values = Record<K | "page", string>;
  const all = { ...defaults, page: "1" } as Values;
  const keys = Object.keys(all) as (keyof Values)[];
  const search = useSearchParams().toString();

  const read = (query: string) => {
    const params = new URLSearchParams(query);
    return Object.fromEntries(keys.map((k) => [k, params.get(k as string) ?? all[k]])) as Values;
  };
  const [state, setState] = useState(() => ({ search, values: read(search) }));
  // The address changed under us (sidebar link, Back/Forward): follow it.
  if (state.search !== search) setState({ search, values: read(search) });

  function write(values: Values) {
    setState({ search: state.search, values });
    const params = new URLSearchParams();
    for (const k of keys) if (values[k] !== all[k]) params.set(k as string, values[k]);
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
  }

  return {
    values: state.values,
    /** True when any filter or sort differs from its default. */
    active: keys.some((k) => k !== "page" && state.values[k] !== all[k]),
    /** Changing a filter goes back to page 1 unless the patch names a page. */
    set: (patch: Partial<Values>) => write({ ...state.values, page: "1", ...patch }),
    reset: () => write(all),
  };
}

/** The slice of a fully loaded list to show, with the page number kept in range. */
export function paginate<T>(rows: T[], page: string, pageSize = 20) {
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(pages, Math.max(1, Math.trunc(Number(page)) || 1));
  return { page: current, pages, rows: rows.slice((current - 1) * pageSize, current * pageSize) };
}

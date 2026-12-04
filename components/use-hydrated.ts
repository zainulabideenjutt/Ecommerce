"use client";

import * as React from "react";

const subscribe = () => () => {};

/** False in server HTML and until React has taken over, true afterwards. */
export function useHydrated(): boolean {
  return React.useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}

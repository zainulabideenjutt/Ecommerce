"use client";

import * as React from "react";
import { useStoreSession } from "@/components/store/store-session-context";
import type { WishlistItemDTO } from "@/shared/wishlist";

export const GUEST_WISHLIST_STORAGE_KEY = "zainwear_guest_wishlist_v1";

export interface StoreWishlistContextValue {
  items: WishlistItemDTO[];
  has(productId: number): boolean;
  toggle(productId: number, variantId?: number | null): Promise<{ saved: boolean }>;
  count: number;
  isPending: boolean;
  isReady: boolean;
  isAuthenticated: boolean;
}

const EMPTY_ITEMS: WishlistItemDTO[] = [];

function hasStoredGuestWishlist(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.localStorage.getItem(GUEST_WISHLIST_STORAGE_KEY);
    return Boolean(raw && raw !== "{}" && raw !== "[]");
  } catch {
    return false;
  }
}

const StoreWishlistContext = React.createContext<StoreWishlistContextValue>({
  items: EMPTY_ITEMS,
  has: () => false,
  toggle: async () => ({ saved: false }),
  count: 0,
  isPending: false,
  isReady: true,
  isAuthenticated: false,
});

interface LiveBridgeProps {
  onState: (state: StoreWishlistContextValue) => void;
  toggleRef: React.MutableRefObject<StoreWishlistContextValue["toggle"] | null>;
  onReady: () => void;
}

const LazyWishlistLiveBridge = React.lazy(async () => {
  const { useWishlist } = await import("@/client/wishlist-store");
  function WishlistLiveBridge({ onState, toggleRef, onReady }: LiveBridgeProps) {
    const wishlist = useWishlist();
    const { items, has, toggle, count, isPending, isReady, isAuthenticated } = wishlist;

    React.useEffect(() => {
      toggleRef.current = toggle;
      onState({ items, has, toggle, count, isPending, isReady, isAuthenticated });
      onReady();
    }, [items, has, toggle, count, isPending, isReady, isAuthenticated, onState, toggleRef, onReady]);

    return null;
  }
  return { default: WishlistLiveBridge };
});

/**
 * Single page-wide wishlist provider for storefront pages.
 * Keeps TanStack DB, Zod, and Better Auth out of the initial anonymous bundle when guest
 * wishlist storage is empty, while eliminating the 24x per-ProductCard hook/session storm.
 */
export function StoreWishlistProvider({ children }: { children: React.ReactNode }) {
  const { userId } = useStoreSession();
  const [engaged, setEngaged] = React.useState(false);
  const [liveState, setLiveState] = React.useState<StoreWishlistContextValue | null>(null);
  const toggleRef = React.useRef<StoreWishlistContextValue["toggle"] | null>(null);
  const readyResolversRef = React.useRef<Array<() => void>>([]);

  React.useEffect(() => {
    if (userId || hasStoredGuestWishlist()) {
      setEngaged(true);
    }
  }, [userId]);

  const handleReady = React.useCallback(() => {
    const resolvers = readyResolversRef.current;
    readyResolversRef.current = [];
    for (const resolve of resolvers) resolve();
  }, []);

  const waitForBridge = React.useCallback(() => {
    if (toggleRef.current) return Promise.resolve();
    return new Promise<void>((resolve) => {
      readyResolversRef.current.push(resolve);
    });
  }, []);

  const getCurrentToggle = React.useCallback(() => toggleRef.current, []);

  const lazyToggle = React.useCallback<StoreWishlistContextValue["toggle"]>(
    async (productId, variantId) => {
      const immediate = getCurrentToggle();
      if (immediate) {
        return immediate(productId, variantId);
      }
      setEngaged(true);
      await waitForBridge();
      const loadedToggle = getCurrentToggle();
      if (!loadedToggle) return { saved: false };
      return loadedToggle(productId, variantId);
    },
    [getCurrentToggle, waitForBridge],
  );

  const value = React.useMemo<StoreWishlistContextValue>(() => {
    if (liveState) return { ...liveState, toggle: lazyToggle };
    return {
      items: EMPTY_ITEMS,
      has: () => false,
      toggle: lazyToggle,
      count: 0,
      isPending: false,
      isReady: true,
      isAuthenticated: Boolean(userId),
    };
  }, [liveState, lazyToggle, userId]);

  return (
    <StoreWishlistContext.Provider value={value}>
      {engaged ? (
        <React.Suspense fallback={null}>
          <LazyWishlistLiveBridge onState={setLiveState} toggleRef={toggleRef} onReady={handleReady} />
        </React.Suspense>
      ) : null}
      {children}
    </StoreWishlistContext.Provider>
  );
}

export function useStoreWishlist(): StoreWishlistContextValue {
  return React.useContext(StoreWishlistContext);
}

export function useStoreWishlistCount(): { count: number; isReady: boolean } {
  const { count, isReady } = useStoreWishlist();
  return { count, isReady };
}

"use client";

import * as React from "react";
import { createCollection, localStorageCollectionOptions } from "@tanstack/db";
import type { Parser, StorageApi } from "@tanstack/db";
import { useLiveQuery } from "@tanstack/react-db";
import { QueryClientContext, useMutation, useQuery } from "@tanstack/react-query";
import { authClient } from "@/client/auth-client";
import { StoreApiError } from "@/client/orders-api";
import { getQueryClient } from "@/client/query-client";
import {
  WISHLIST_MAX_ITEMS,
  guestWishlistItemSchema,
  type GuestWishlistItem,
  type WishlistItemDTO,
  type WishlistResponse,
} from "@/shared/wishlist";

export const GUEST_WISHLIST_STORAGE_KEY = "zainwear_guest_wishlist_v1";

const EMPTY_GUEST_ITEMS: GuestWishlistItem[] = [];
const EMPTY_WISHLIST_ITEMS: WishlistItemDTO[] = [];

function createFallbackMemoryStorage(): StorageApi {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };
}

const WISHLIST_TOGGLE_MUTATION_KEY = ["me", "wishlist", "toggle"] as const;
let mergedForUser: string | null = null;
let inFlightMerge: Promise<void> | null = null;
let wishlistWrites: Promise<unknown> = Promise.resolve();

function createSafeLocalStorage(): StorageApi | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }
  const fallback = createFallbackMemoryStorage();
  try {
    const ls = window.localStorage;
    return {
      getItem(key: string) {
        try {
          return ls.getItem(key);
        } catch {
          return fallback.getItem(key);
        }
      },
      setItem(key: string, value: string) {
        try {
          ls.setItem(key, value);
        } catch {
          fallback.setItem(key, value);
        }
      },
      removeItem(key: string) {
        try {
          ls.removeItem(key);
        } catch {
          fallback.removeItem(key);
        }
      },
    };
  } catch {
    return fallback;
  }
}

function resolveStorage(): StorageApi | undefined {
  return createSafeLocalStorage();
}

const safeWishlistParser: Parser = {
  parse(raw: string): Record<string, { versionKey: string; data: GuestWishlistItem }> {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return {};
      }
      const clean: Record<string, { versionKey: string; data: GuestWishlistItem }> = {};
      for (const [encodedKey, entry] of Object.entries(parsed as Record<string, unknown>)) {
        if (
          entry &&
          typeof entry === "object" &&
          "versionKey" in entry &&
          typeof (entry as { versionKey: unknown }).versionKey === "string" &&
          "data" in entry
        ) {
          const item = guestWishlistItemSchema.safeParse((entry as { data: unknown }).data);
          if (item.success && encodedKey === `n:${item.data.productId}`) {
            clean[encodedKey] = {
              versionKey: (entry as { versionKey: string }).versionKey,
              data: item.data,
            };
          }
        }
      }
      return clean;
    } catch {
      return {};
    }
  },
  stringify(data: unknown): string {
    return JSON.stringify(data);
  },
};

export const guestWishlistCollection = createCollection(
  localStorageCollectionOptions({
    id: "guest-wishlist",
    storageKey: GUEST_WISHLIST_STORAGE_KEY,
    schema: guestWishlistItemSchema,
    getKey: (item) => item.productId,
    startSync: true,
    storage: resolveStorage(),
    parser: safeWishlistParser,
  }),
);

function ensureWishlistSyncStarted(): void {
  if (guestWishlistCollection.status === "idle" || guestWishlistCollection.status === "cleaned-up") {
    guestWishlistCollection.startSyncImmediate();
  }
}

export function getGuestWishlistItems(): GuestWishlistItem[] {
  ensureWishlistSyncStarted();
  return Array.from(guestWishlistCollection.values()).sort(
    (a, b) => b.addedAt - a.addedAt || b.productId - a.productId,
  );
}

export function addGuestWishlistItem(productId: number, variantId?: number | null): boolean {
  if (!Number.isInteger(productId) || productId <= 0) return false;
  ensureWishlistSyncStarted();
  const normalizedVariantId =
    variantId !== undefined && variantId !== null && Number.isInteger(variantId) && variantId > 0
      ? variantId
      : null;

  const existing = guestWishlistCollection.get(productId);
  if (existing) {
    if (normalizedVariantId !== null && existing.variantId !== normalizedVariantId) {
      guestWishlistCollection.update(productId, (draft) => {
        draft.variantId = normalizedVariantId;
      });
    }
    return true;
  }

  if (guestWishlistCollection.size >= WISHLIST_MAX_ITEMS) {
    return false;
  }

  guestWishlistCollection.insert({
    productId,
    variantId: normalizedVariantId,
    addedAt: Date.now(),
  });
  return true;
}

export function removeGuestWishlistItem(productId: number): void {
  if (!Number.isInteger(productId) || productId <= 0) return;
  ensureWishlistSyncStarted();
  if (guestWishlistCollection.has(productId)) {
    guestWishlistCollection.delete(productId);
  }
}

export function clearGuestWishlist(): void {
  ensureWishlistSyncStarted();
  const keys = Array.from(guestWishlistCollection.keys());
  if (keys.length > 0) {
    guestWishlistCollection.delete(keys);
  }
  guestWishlistCollection.utils.clearStorage();
}

async function wishlistRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    credentials: "same-origin",
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  });
  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      parsed = null;
    }
  }
  if (!res.ok) {
    const err =
      parsed && typeof parsed === "object" && "error" in parsed
        ? (parsed as { error: { code?: string; message?: string; fields?: Record<string, string[] | string> } }).error
        : null;
    const fields: Record<string, string> = {};
    if (err?.fields) {
      for (const [k, v] of Object.entries(err.fields)) {
        fields[k] = Array.isArray(v) ? (v[0] ?? "") : String(v);
      }
    }
    throw new StoreApiError(
      res.status,
      err?.code ?? "REQUEST_FAILED",
      err?.message ?? "Could not update your wishlist. Please try again.",
      fields,
    );
  }
  if (text && parsed === null) {
    throw new StoreApiError(res.status, "INVALID_RESPONSE", "Could not read server response. Please try again.");
  }
  return parsed as T;
}

export interface UseWishlistReturn {
  items: WishlistItemDTO[];
  has(productId: number): boolean;
  toggle(productId: number, variantId?: number | null): Promise<{ saved: boolean }>;
  count: number;
  isPending: boolean;
  isReady: boolean;
  isAuthenticated: boolean;
}

export function useWishlist(): UseWishlistReturn {
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => {
    setMounted(true);
  }, []);

  const contextClient = React.useContext(QueryClientContext);
  const queryClient = React.useMemo(() => contextClient ?? getQueryClient(), [contextClient]);

  const { data: session, isPending: sessionPending } = authClient.useSession();
  const userId = session?.user && !(session.user as { banned?: boolean | null }).banned ? session.user.id : null;
  const isAuthenticated = Boolean(userId);

  const { data: guestRows } = useLiveQuery({
    query: (q) =>
      q
        .from({ item: guestWishlistCollection })
        .orderBy(({ item }) => item.addedAt, "desc")
        .orderBy(({ item }) => item.productId, "desc"),
  });

  const guestItems = mounted ? guestRows : EMPTY_GUEST_ITEMS;

  const queryKey = React.useMemo(() => ["me", "wishlist", userId] as const, [userId]);

  const wishlistQuery = useQuery<WishlistResponse>(
    {
      queryKey,
      enabled: mounted && isAuthenticated,
      queryFn: () => wishlistRequest<WishlistResponse>("/api/me/wishlist"),
    },
    queryClient,
  );

  // Merge guest localStorage wishlist into the authenticated account ONCE globally per sign-in
  // (deduped at module scope so 24 ProductCard instances never trigger a merge storm).
  React.useEffect(() => {
    if (!mounted) return;
    if (!userId) {
      mergedForUser = null;
      return;
    }
    if (mergedForUser === userId || inFlightMerge) return;

    const localItems = getGuestWishlistItems();
    if (localItems.length === 0) {
      mergedForUser = userId;
      return;
    }

    mergedForUser = userId;
    const mergePromise = wishlistRequest<WishlistResponse>("/api/me/wishlist/merge", {
      method: "POST",
      body: JSON.stringify({ items: localItems }),
    })
      .then((res) => {
        queryClient.setQueryData(queryKey, res);
        clearGuestWishlist();
      })
      .catch(() => {
        mergedForUser = null;
      })
      .finally(() => {
        if (inFlightMerge === mergePromise) inFlightMerge = null;
      });
    inFlightMerge = mergePromise;
  }, [mounted, userId, queryClient, queryKey]);

  const toggleMutation = useMutation<
    { saved: boolean; items: WishlistItemDTO[] },
    Error,
    { productId: number; variantId: number | null; shouldSave: boolean },
    { previous?: WishlistResponse }
  >(
    {
      mutationKey: WISHLIST_TOGGLE_MUTATION_KEY,
      mutationFn: async ({ productId, variantId, shouldSave }) => {
        // Serialize authenticated writes so rapid toggles on multiple cards never race out of order.
        const run = async () => {
          if (shouldSave) {
            const res = await wishlistRequest<WishlistResponse>("/api/me/wishlist", {
              method: "POST",
              body: JSON.stringify({ productId, variantId }),
            });
            return { saved: true, items: res.items };
          }
          const res = await wishlistRequest<WishlistResponse>(`/api/me/wishlist/${productId}`, {
            method: "DELETE",
          });
          return { saved: false, items: res.items };
        };
        const next = wishlistWrites.then(run, run);
        wishlistWrites = next.catch(() => undefined);
        return next;
      },
      onMutate: async ({ productId, variantId, shouldSave }) => {
        await queryClient.cancelQueries({ queryKey });
        const previous = queryClient.getQueryData<WishlistResponse>(queryKey);
        const current = previous?.items ?? [];
        const nextItems = shouldSave
          ? [
              { productId, variantId, addedAt: Date.now() },
              ...current.filter((item) => item.productId !== productId),
            ]
          : current.filter((item) => item.productId !== productId);
        queryClient.setQueryData<WishlistResponse>(queryKey, { items: nextItems });
        return { previous };
      },
      onError: (_err, vars, ctx) => {
        // Only roll back if no other toggle is currently in flight; otherwise re-sync.
        if (queryClient.isMutating({ mutationKey: WISHLIST_TOGGLE_MUTATION_KEY }) <= 1) {
          if (ctx?.previous) {
            queryClient.setQueryData(queryKey, ctx.previous);
          } else {
            void queryClient.invalidateQueries({ queryKey });
          }
        } else {
          void queryClient.invalidateQueries({ queryKey });
        }
        void vars;
      },
      onSuccess: (data) => {
        if (queryClient.isMutating({ mutationKey: WISHLIST_TOGGLE_MUTATION_KEY }) <= 1) {
          queryClient.setQueryData<WishlistResponse>(queryKey, { items: data.items });
        }
      },
    },
    queryClient,
  );

  const items = React.useMemo<WishlistItemDTO[]>(() => {
    if (!mounted) return EMPTY_WISHLIST_ITEMS;
    if (isAuthenticated) {
      return wishlistQuery.data?.items ?? EMPTY_WISHLIST_ITEMS;
    }
    return guestItems;
  }, [mounted, isAuthenticated, wishlistQuery.data, guestItems]);

  const productIdSet = React.useMemo(() => new Set(items.map((item) => item.productId)), [items]);

  const has = React.useCallback((productId: number) => productIdSet.has(productId), [productIdSet]);

  const toggle = React.useCallback(
    async (productId: number, variantId?: number | null): Promise<{ saved: boolean }> => {
      if (!Number.isInteger(productId) || productId <= 0) {
        return { saved: false };
      }
      const normalizedVariantId =
        variantId !== undefined && variantId !== null && Number.isInteger(variantId) && variantId > 0
          ? variantId
          : null;

      if (!isAuthenticated) {
        const currentlySaved = guestWishlistCollection.has(productId);
        if (currentlySaved) {
          removeGuestWishlistItem(productId);
          return { saved: false };
        }
        const added = addGuestWishlistItem(productId, normalizedVariantId);
        return { saved: added };
      }

      const shouldSave = !productIdSet.has(productId);
      const res = await toggleMutation.mutateAsync({
        productId,
        variantId: normalizedVariantId,
        shouldSave,
      });
      return { saved: res.saved };
    },
    [isAuthenticated, productIdSet, toggleMutation],
  );

  const isReady = mounted && (!sessionPending && (!isAuthenticated || !wishlistQuery.isLoading));
  const isPending = toggleMutation.isPending || (isAuthenticated && wishlistQuery.isFetching);

  return {
    items,
    has,
    toggle,
    count: items.length,
    isPending,
    isReady,
    isAuthenticated,
  };
}

export function useWishlistCount(): { count: number; isReady: boolean } {
  const { count, isReady } = useWishlist();
  return { count, isReady };
}

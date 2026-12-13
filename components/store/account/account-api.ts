"use client";

import { StoreApiError } from "@/client/orders-api";
import { prepareUploadImage } from "@/client/image-webp";
import { t } from "@/i18n";
import type {
  AddressDTO,
  AddressInput,
  AddressUpdateInput,
  ChangePasswordInput,
  CustomerOrderGroup,
  CustomerOrderPeriod,
  CustomerOrderSort,
  CustomerOrdersResult,
  CustomerProfileDTO,
  UpdateProfileInput,
} from "@/shared/account";
import type { PaymentMethod } from "@/shared/settings";
import type { CancelOrderResult, OrderDetail, StoreCitiesResult } from "@/shared/orders";
import type { MyReview, ProductReviewsResult, ReviewInput } from "@/shared/reviews";
import type { StorefrontProductCard, StorefrontProductListResult } from "@/shared/storefront";

/** My orders search and filters (FR-8.1); leave a field out for "all". */
export interface OrderListFilters {
  q?: string;
  status?: CustomerOrderGroup;
  period?: CustomerOrderPeriod;
  payment?: PaymentMethod;
  sort?: CustomerOrderSort;
}

export const accountKeys = {
  profile: ["me", "profile"] as const,
  addresses: ["me", "addresses"] as const,
  orders: (page: number, pageSize: number, filters: OrderListFilters = {}) =>
    ["me", "orders", page, pageSize, filters] as const,
  orderDetail: (orderNumber: string) => ["orders", "detail", orderNumber] as const,
  cities: ["store", "cities"] as const,
  guestWishlistProducts: (ids: number[]) => ["wishlist", "guest-products", ...ids] as const,
};

function normalizeFields(raw: Record<string, string[] | string> | undefined): Record<string, string> {
  if (!raw) return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    out[key] = Array.isArray(value) ? (value[0] ?? "") : String(value);
  }
  return out;
}

async function request<T>(
  path: string,
  init: { method?: "GET" | "POST" | "PATCH" | "DELETE"; json?: unknown; body?: FormData; signal?: AbortSignal } = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (init.json !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? (init.json !== undefined || init.body ? "POST" : "GET"),
      headers,
      body: init.body ?? (init.json !== undefined ? JSON.stringify(init.json) : undefined),
      signal: init.signal,
      credentials: "same-origin",
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new StoreApiError(0, "NETWORK_ERROR", t("orders.ui.error.network"));
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  let body: unknown = null;
  if (text.length > 0) {
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      body = null;
    }
  }

  if (!res.ok) {
    const err = (
      body as {
        error?: { code?: string; message?: string; fields?: Record<string, string[] | string> };
      } | null
    )?.error;
    throw new StoreApiError(
      res.status,
      err?.code ?? "UNKNOWN",
      err?.message ?? t("orders.ui.error.generic"),
      normalizeFields(err?.fields),
    );
  }

  return body as T;
}

const MAX_WISHLIST_HYDRATION_PAGES = 25;

export const accountApi = {
  getProfile: (signal?: AbortSignal) => request<CustomerProfileDTO>("/api/me", { signal }),
  updateProfile: (input: UpdateProfileInput) =>
    request<CustomerProfileDTO>("/api/me", { method: "PATCH", json: input }),
  changePassword: (input: ChangePasswordInput) =>
    request<{ ok: true }>("/api/me/password", { method: "POST", json: input }),
  listAddresses: (signal?: AbortSignal) => request<{ addresses: AddressDTO[] }>("/api/me/addresses", { signal }),
  createAddress: (input: AddressInput) =>
    request<{ address: AddressDTO }>("/api/me/addresses", { method: "POST", json: input }),
  updateAddress: (id: number, input: AddressUpdateInput) =>
    request<{ address: AddressDTO }>(`/api/me/addresses/${id}`, { method: "PATCH", json: input }),
  deleteAddress: (id: number) =>
    request<void>(`/api/me/addresses/${id}`, { method: "DELETE" }),
  listOrders: (page = 1, pageSize = 10, signal?: AbortSignal, filters: OrderListFilters = {}) => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    for (const [key, value] of Object.entries(filters)) {
      if (value) params.set(key, value);
    }
    return request<CustomerOrdersResult>(`/api/me/orders?${params}`, { signal });
  },
  getOrderDetail: (orderNumber: string, signal?: AbortSignal) =>
    request<OrderDetail>(`/api/orders/${encodeURIComponent(orderNumber)}`, { signal }),
  cancelOrder: (orderNumber: string, reason?: string | null) =>
    request<CancelOrderResult>(`/api/orders/${encodeURIComponent(orderNumber)}/cancel`, {
      method: "POST",
      json: { reason: reason ?? null },
    }),
  getProductReviews: (slug: string, page: number) =>
    request<ProductReviewsResult>(`/api/products/${encodeURIComponent(slug)}/reviews?page=${page}`),
  createReview: async (productId: number, input: ReviewInput, photo: File | null) => {
    const body = new FormData();
    body.set("data", JSON.stringify(input));
    if (photo) body.set("photo", await prepareUploadImage(photo, { maxWidth: 1280 }));
    return request<{ review: MyReview }>(`/api/products/${productId}/reviews`, { body });
  },
  listCities: (signal?: AbortSignal) => request<StoreCitiesResult>("/api/store/cities", { signal }),

  /**
   * Hydrates guest wishlist product cards via GET /api/products?limit=24&page=N.
   * Stops early once every requested productId is resolved or `hasMore` is false.
   */
  async fetchProductsByIds(
    ids: number[],
    signal?: AbortSignal,
  ): Promise<Map<number, StorefrontProductCard>> {
    const wanted = new Set(ids.filter((id) => Number.isInteger(id) && id > 0));
    const found = new Map<number, StorefrontProductCard>();
    if (wanted.size === 0) return found;

    for (let page = 1; page <= MAX_WISHLIST_HYDRATION_PAGES; page++) {
      const res = await request<StorefrontProductListResult>(`/api/products?limit=24&page=${page}`, {
        signal,
      });
      for (const product of res.items) {
        if (wanted.has(product.id)) {
          found.set(product.id, product);
        }
      }
      if (found.size >= wanted.size || !res.hasMore) {
        break;
      }
    }
    return found;
  },
};

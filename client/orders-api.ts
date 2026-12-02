"use client";

import { t } from "@/i18n";
import {
  ORDER_TOKEN_HEADER,
  type CancelOrderResult,
  type CheckoutQuoteRequestInput,
  type CheckoutQuoteResult,
  type OrderDetail,
  type OrderLookupRequestInput,
  type OrderLookupResult,
  type PlaceOrderRequestInput,
  type PlaceOrderResult,
  type RecentOrdersRequestInput,
  type RecentOrdersResult,
  type StoreCitiesResult,
} from "@/shared/orders";

// Thin fetch wrappers for the Phase 7 storefront endpoints. Errors use the one API shape
// { error: { code, message, fields? } } and surface as StoreApiError.

export class StoreApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = "StoreApiError";
  }
}

async function request<T>(
  path: string,
  init: { method?: "GET" | "POST"; json?: unknown; token?: string | null; signal?: AbortSignal } = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (init.json !== undefined) headers["Content-Type"] = "application/json";
  if (init.token) headers[ORDER_TOKEN_HEADER] = init.token;
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? (init.json !== undefined ? "POST" : "GET"),
      headers,
      body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
      signal: init.signal,
      credentials: "same-origin",
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new StoreApiError(0, "NETWORK_ERROR", t("orders.ui.error.network"));
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (body as { error?: { code?: string; message?: string; fields?: Record<string, string> } } | null)
      ?.error;
    throw new StoreApiError(
      res.status,
      err?.code ?? "UNKNOWN",
      err?.message ?? t("orders.ui.error.generic"),
      err?.fields ?? {},
    );
  }
  return body as T;
}

export const ordersApi = {
  cities: (signal?: AbortSignal) => request<StoreCitiesResult>("/api/store/cities", { signal }),
  quote: (input: CheckoutQuoteRequestInput, signal?: AbortSignal) =>
    request<CheckoutQuoteResult>("/api/checkout/quote", { json: input, signal }),
  place: (input: PlaceOrderRequestInput) => request<PlaceOrderResult>("/api/checkout/orders", { json: input }),
  recent: (input: RecentOrdersRequestInput, signal?: AbortSignal) =>
    request<RecentOrdersResult>("/api/orders/recent", { json: input, signal }),
  lookup: (input: OrderLookupRequestInput) => request<OrderLookupResult>("/api/orders/lookup", { json: input }),
  detail: (orderNumber: string, token: string, signal?: AbortSignal) =>
    request<OrderDetail>(`/api/orders/${encodeURIComponent(orderNumber)}`, { token, signal }),
  cancel: (orderNumber: string, token: string, reason?: string | null) =>
    request<CancelOrderResult>(`/api/orders/${encodeURIComponent(orderNumber)}/cancel`, {
      json: { reason: reason ?? null },
      token,
    }),
};

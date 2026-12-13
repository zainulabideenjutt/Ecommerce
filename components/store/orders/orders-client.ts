"use client";

import { StoreApiError } from "@/client/orders-api";
import { prepareUploadImage } from "@/client/image-webp";
import { t } from "@/i18n";
import { ORDER_TOKEN_HEADER, type CancelOrderResult, type OrderDetail } from "@/shared/orders";
import type { ReturnRequestInput } from "@/shared/returns";
import type { PaymentPageState, PayOrderRequestInput, PayOrderResult } from "@/shared/payments";

// M3 cross-device order client: accepts optional guest token (string | null) and sends
// credentials: "include" so signed-in owners can view or cancel orders on any device, while
// guest orders still authenticate via X-Order-Token.
async function requestOrder<T>(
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
      credentials: "include",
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

export function fetchOrderDetail(
  orderNumber: string,
  token?: string | null,
  signal?: AbortSignal,
): Promise<OrderDetail> {
  return requestOrder<OrderDetail>(`/api/orders/${encodeURIComponent(orderNumber)}`, {
    token: token ?? null,
    signal,
  });
}

export function cancelOrder(
  orderNumber: string,
  token?: string | null,
  reason?: string | null,
): Promise<CancelOrderResult> {
  return requestOrder<CancelOrderResult>(`/api/orders/${encodeURIComponent(orderNumber)}/cancel`, {
    method: "POST",
    json: { reason: reason ?? null },
    token: token ?? null,
  });
}

/** FR-P.3: the pay page's order and payment state. */
export function fetchPaymentPage(
  orderNumber: string,
  token?: string | null,
  signal?: AbortSignal,
): Promise<{ order: OrderDetail; payment: PaymentPageState }> {
  return requestOrder(`/api/checkout/orders/${encodeURIComponent(orderNumber)}/pay`, { token: token ?? null, signal });
}

/** Pay online (again) — returns the gateway form to post — or switch to Cash on Delivery. */
export function startPayment(orderNumber: string, method: PayOrderRequestInput["method"], token?: string | null): Promise<PayOrderResult> {
  return requestOrder<PayOrderResult>(`/api/checkout/orders/${encodeURIComponent(orderNumber)}/pay`, {
    method: "POST",
    json: { method },
    token: token ?? null,
  });
}

/** FR-R.4: multipart (JSON "data" + optional "photo"); returns the refreshed order. */
export async function submitReturnRequest(
  orderNumber: string,
  input: ReturnRequestInput,
  photo: File | null,
  token?: string | null,
): Promise<{ order: OrderDetail }> {
  const form = new FormData();
  form.set("data", JSON.stringify(input));
  if (photo) form.set("photo", await prepareUploadImage(photo, { maxWidth: 1280 }));
  let res: Response;
  try {
    res = await fetch(`/api/orders/${encodeURIComponent(orderNumber)}/returns`, {
      method: "POST",
      headers: { Accept: "application/json", ...(token ? { [ORDER_TOKEN_HEADER]: token } : {}) },
      body: form,
      credentials: "include",
    });
  } catch {
    throw new StoreApiError(0, "NETWORK_ERROR", t("orders.ui.error.network"));
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (body as { error?: { code?: string; message?: string; fields?: Record<string, string[] | string> } } | null)?.error;
    const fields = Object.fromEntries(Object.entries(err?.fields ?? {}).map(([k, v]) => [k, Array.isArray(v) ? (v[0] ?? "") : v]));
    throw new StoreApiError(res.status, err?.code ?? "UNKNOWN", err?.message ?? t("orders.ui.error.generic"), fields);
  }
  return body as { order: OrderDetail };
}

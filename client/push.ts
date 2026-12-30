"use client";

import { ORDER_TOKEN_HEADER } from "@/shared/order-token-header";
import type { PublicPushConfig } from "@/shared/push";

const PUSH_ENDPOINT_KEY = "zw.pushEndpoint";
const PUSH_DISMISSED_KEY = "zw.pushPromptDismissedAt";
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function isPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "Notification" in window &&
    "serviceWorker" in navigator &&
    "PushManager" in window
  );
}

export function getPushPermission(): NotificationPermission | "unsupported" {
  if (!isPushSupported()) return "unsupported";
  return Notification.permission;
}

export function getSavedPushEndpoint(): string | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(PUSH_ENDPOINT_KEY);
  } catch {
    return null;
  }
}

function savePushEndpoint(endpoint: string | null): void {
  try {
    if (typeof window === "undefined") return;
    if (endpoint) window.localStorage.setItem(PUSH_ENDPOINT_KEY, endpoint);
    else window.localStorage.removeItem(PUSH_ENDPOINT_KEY);
  } catch {
    // ignore storage errors
  }
}

export function isPushPromptDismissed(): boolean {
  try {
    if (typeof window === "undefined") return true;
    const raw = window.localStorage.getItem(PUSH_DISMISSED_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

export function dismissPushPrompt(): void {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(PUSH_DISMISSED_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function uint8Equal(a: ArrayBuffer | null, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.byteLength) return false;
  const view = new Uint8Array(a);
  for (let i = 0; i < view.byteLength; i++) {
    if (view[i] !== b[i]) return false;
  }
  return true;
}

export async function fetchPushConfig(signal?: AbortSignal): Promise<PublicPushConfig> {
  const res = await fetch("/api/push/config", {
    headers: { Accept: "application/json" },
    credentials: "same-origin",
    signal,
  });
  if (!res.ok) return { enabled: false, vapidPublicKey: null };
  return (await res.json()) as PublicPushConfig;
}

async function ensureServiceWorkerRegistration(): Promise<ServiceWorkerRegistration> {
  const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  return registration;
}

async function ensureSubscribed(vapidPublicKey: string): Promise<PushSubscription> {
  const reg = await ensureServiceWorkerRegistration();
  const appServerKey = urlBase64ToUint8Array(vapidPublicKey);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !uint8Equal(sub.options.applicationServerKey, appServerKey)) {
    await sub.unsubscribe().catch(() => {});
    sub = null;
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: appServerKey,
    });
  }
  return sub;
}

async function sendSubscriptionToServer(
  sub: PushSubscription,
  opts?: { orderNumber?: string; orderToken?: string | null },
): Promise<void> {
  const json = sub.toJSON();
  const endpoint = json.endpoint ?? sub.endpoint;
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!endpoint || !p256dh || !auth) {
    throw new Error("Browser returned an incomplete push subscription.");
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (opts?.orderToken) headers[ORDER_TOKEN_HEADER] = opts.orderToken;

  const res = await fetch("/api/push/subscribe", {
    method: "POST",
    headers,
    credentials: "same-origin",
    body: JSON.stringify({
      subscription: { endpoint, keys: { p256dh, auth } },
      ...(opts?.orderNumber ? { orderNumber: opts.orderNumber } : {}),
      ...(opts?.orderToken ? { orderToken: opts.orderToken } : {}),
    }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(body?.error?.message ?? "Could not save notification subscription.");
  }
  savePushEndpoint(endpoint);
}

export type EnablePushResult =
  | { status: "enabled"; endpoint: string }
  | { status: "denied" }
  | { status: "unsupported" }
  | { status: "disabled" };

/**
 * Prompts the browser for notification permission (if still default), subscribes via Web Push,
 * and saves the subscription on the server (optionally linked to an order).
 */
export async function enableBrowserPush(opts?: {
  orderNumber?: string;
  orderToken?: string | null;
}): Promise<EnablePushResult> {
  if (!isPushSupported()) return { status: "unsupported" };
  const config = await fetchPushConfig();
  if (!config.enabled || !config.vapidPublicKey) return { status: "disabled" };

  let permission = Notification.permission;
  if (permission === "default") {
    permission = await Notification.requestPermission();
  }
  if (permission !== "granted") {
    return { status: "denied" };
  }

  const sub = await ensureSubscribed(config.vapidPublicKey);
  await sendSubscriptionToServer(sub, opts);
  return { status: "enabled", endpoint: sub.endpoint };
}

/** Silently registers/links an already-permitted browser subscription to a newly created or viewed order. */
export async function syncPushForOrder(orderNumber: string, orderToken?: string | null): Promise<boolean> {
  if (!isPushSupported() || Notification.permission !== "granted") return false;
  try {
    const config = await fetchPushConfig();
    if (!config.enabled || !config.vapidPublicKey) return false;
    const sub = await ensureSubscribed(config.vapidPublicKey);
    await sendSubscriptionToServer(sub, { orderNumber, orderToken });
    return true;
  } catch {
    return false;
  }
}

export async function disableBrowserPush(): Promise<void> {
  if (!isPushSupported()) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = await reg?.pushManager.getSubscription();
    const endpoint = sub?.endpoint ?? getSavedPushEndpoint();
    if (sub) await sub.unsubscribe().catch(() => {});
    if (endpoint) {
      await fetch("/api/push/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ endpoint }),
      }).catch(() => {});
    }
  } finally {
    savePushEndpoint(null);
  }
}

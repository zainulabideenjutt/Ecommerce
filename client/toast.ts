"use client";

import type { ExternalToast } from "sonner";

type Listener = () => void;

let mounted = false;
const listeners = new Set<Listener>();

export function isToasterMounted(): boolean {
  return mounted;
}

export function subscribeToasterMount(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function ensureToasterMounted(): void {
  if (mounted) return;
  mounted = true;
  for (const listener of listeners) listener();
}

type ToastLevel = "success" | "info" | "warning" | "error";

function notify(level: ToastLevel, message: string, data?: ExternalToast): void {
  ensureToasterMounted();
  void import("sonner").then(({ toast }) => {
    toast[level](message, data);
  });
}

export const showToast = {
  success: (message: string, data?: ExternalToast) => notify("success", message, data),
  info: (message: string, data?: ExternalToast) => notify("info", message, data),
  warning: (message: string, data?: ExternalToast) => notify("warning", message, data),
  error: (message: string, data?: ExternalToast) => notify("error", message, data),
};

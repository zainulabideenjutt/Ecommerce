"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

const LazyPushPrompt = React.lazy(() =>
  import("./push-prompt").then((m) => ({ default: m.PushPrompt })),
);

/**
 * Delays importing `PushPrompt` (and its push/API helpers) until after first user interaction
 * plus 5s (or a 12s idle fallback), keeping it completely off the initial storefront load.
 */
export function PushPromptLazy() {
  const pathname = usePathname();
  const [ready, setReady] = React.useState(false);
  const isOrderRoute = pathname.startsWith("/order-received/") || pathname.startsWith("/orders/");

  React.useEffect(() => {
    if (ready || isOrderRoute) return;
    if (
      typeof window === "undefined" ||
      !("Notification" in window) ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window)
    ) {
      return;
    }
    if (Notification.permission !== "default") return;

    let scheduled = false;
    let timer: number | null = null;
    const events = ["pointerdown", "keydown", "scroll"] as const;

    const mount = () => {
      for (const evt of events) window.removeEventListener(evt, scheduleAfterInteraction);
      setReady(true);
    };

    const scheduleAfterInteraction = () => {
      if (scheduled) return;
      scheduled = true;
      for (const evt of events) window.removeEventListener(evt, scheduleAfterInteraction);
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(mount, 5000);
    };

    for (const evt of events) {
      window.addEventListener(evt, scheduleAfterInteraction, { passive: true, once: true });
    }
    timer = window.setTimeout(mount, 12_000);

    return () => {
      for (const evt of events) window.removeEventListener(evt, scheduleAfterInteraction);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [ready, isOrderRoute]);

  if (!ready || isOrderRoute) return null;

  return (
    <React.Suspense fallback={null}>
      <LazyPushPrompt immediate />
    </React.Suspense>
  );
}

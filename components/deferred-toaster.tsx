"use client";

import * as React from "react";
import type { ToasterProps } from "sonner";
import { ensureToasterMounted, isToasterMounted, subscribeToasterMount } from "@/client/toast";

const LazyToaster = React.lazy(() =>
  import("@/components/ui/sonner").then((m) => ({ default: m.Toaster })),
);

/**
 * Defers loading sonner until the first toast, first user interaction, or browser idle,
 * keeping it off the initial mobile FCP/LCP/TBT bundle path.
 */
export function DeferredToaster(props: ToasterProps) {
  const [ready, setReady] = React.useState(isToasterMounted);

  React.useEffect(() => {
    if (ready) return;
    const activate = () => {
      ensureToasterMounted();
      setReady(true);
    };
    const unsubscribe = subscribeToasterMount(() => setReady(true));
    window.addEventListener("pointerdown", activate, { passive: true, once: true });
    window.addEventListener("keydown", activate, { passive: true, once: true });

    let idleId: number | null = null;
    let timerId: number | null = null;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === "function") {
      idleId = win.requestIdleCallback(activate, { timeout: 3000 });
    } else {
      timerId = window.setTimeout(activate, 3000);
    }

    return () => {
      unsubscribe();
      window.removeEventListener("pointerdown", activate);
      window.removeEventListener("keydown", activate);
      if (idleId !== null && typeof win.cancelIdleCallback === "function") {
        win.cancelIdleCallback(idleId);
      }
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [ready]);

  if (!ready) return null;

  return (
    <React.Suspense fallback={null}>
      <LazyToaster {...props} />
    </React.Suspense>
  );
}

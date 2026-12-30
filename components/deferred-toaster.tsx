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

    return () => {
      unsubscribe();
      window.removeEventListener("pointerdown", activate);
      window.removeEventListener("keydown", activate);
    };
  }, [ready]);

  if (!ready) return null;

  return (
    <React.Suspense fallback={null}>
      <LazyToaster {...props} />
    </React.Suspense>
  );
}

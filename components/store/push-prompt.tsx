"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import Bell from "lucide-react/icons/bell";
import X from "lucide-react/icons/x";
import { showToast } from "@/client/toast";
import {
  dismissPushPrompt,
  enableBrowserPush,
  fetchPushConfig,
  isPushPromptDismissed,
  isPushSupported,
} from "@/client/push";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n/store";

/**
 * Dismissible storefront opt-in card (bottom-left so it never overlaps the bottom-right WhatsApp button).
 * Clicking Allow triggers the browser's native notification permission prompt and saves the subscription.
 */
export function PushPrompt({ immediate = false }: { immediate?: boolean } = {}) {
  const pathname = usePathname();
  const [visible, setVisible] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const isOrderRoute = pathname.startsWith("/order-received/") || pathname.startsWith("/orders/");

  React.useEffect(() => {
    if (isOrderRoute || !isPushSupported()) return;
    if (Notification.permission !== "default" || isPushPromptDismissed()) return;

    let cancelled = false;
    let scheduled = false;
    let timer: number | null = null;
    const controller = new AbortController();
    const events = ["pointerdown", "keydown", "scroll"] as const;

    const loadConfig = () => {
      fetchPushConfig(controller.signal)
        .then((cfg) => {
          if (!cancelled && cfg.enabled && cfg.vapidPublicKey && Notification.permission === "default") {
            setVisible(true);
          }
        })
        .catch(() => {});
    };

    if (immediate) {
      loadConfig();
      return () => {
        cancelled = true;
        controller.abort();
      };
    }

    const scheduleAfterInteraction = () => {
      if (scheduled) return;
      scheduled = true;
      for (const evt of events) window.removeEventListener(evt, scheduleAfterInteraction);
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(loadConfig, 5000);
    };

    for (const evt of events) {
      window.addEventListener(evt, scheduleAfterInteraction, { passive: true, once: true });
    }
    // Fallback for passive visitors so the opt-in card never blocks Lighthouse initial load.
    timer = window.setTimeout(loadConfig, 12_000);

    return () => {
      cancelled = true;
      for (const evt of events) window.removeEventListener(evt, scheduleAfterInteraction);
      if (timer !== null) window.clearTimeout(timer);
      controller.abort();
    };
  }, [isOrderRoute, immediate]);

  if (!visible || isOrderRoute) return null;

  async function handleAllow() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await enableBrowserPush();
      setVisible(false);
      if (res.status === "enabled") {
        showToast.success(t("push.store.enabledToast"));
      } else if (res.status === "denied") {
        dismissPushPrompt();
        showToast.info(t("push.store.deniedToast"));
      }
    } catch {
      showToast.error(t("push.store.errorToast"));
    } finally {
      setBusy(false);
    }
  }

  function handleDismiss() {
    dismissPushPrompt();
    setVisible(false);
  }

  return (
    <aside
      aria-label={t("push.store.promptTitle")}
      data-testid="push-optin-prompt"
      className="fixed right-20 bottom-4 left-4 z-30 -translate-y-(--bottom-bar-height) rounded-xl border bg-card p-4 shadow-card transition-transform duration-200 ease-out sm:right-auto sm:left-6 sm:w-full sm:max-w-sm lg:bottom-6 print:hidden"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand"
        >
          <Bell className="size-4.5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">{t("push.store.promptTitle")}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t("push.store.promptBody")}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() => void handleAllow()}
              data-testid="push-prompt-allow"
              className="min-h-11 px-4 lg:h-8 lg:min-h-0"
            >
              {busy ? t("push.store.enabling") : t("push.store.allow")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={handleDismiss}
              data-testid="push-prompt-dismiss"
              className="min-h-11 px-3 text-muted-foreground lg:h-8 lg:min-h-0"
            >
              {t("push.store.later")}
            </Button>
          </div>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label={t("push.store.dismiss")}
          className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-surface-mid hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:size-9"
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>
    </aside>
  );
}

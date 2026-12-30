"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import Bell from "lucide-react/icons/bell";
import X from "lucide-react/icons/x";
import { toast } from "sonner";
import {
  dismissPushPrompt,
  enableBrowserPush,
  fetchPushConfig,
  isPushPromptDismissed,
  isPushSupported,
} from "@/client/push";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";

/**
 * Dismissible storefront opt-in card (bottom-left so it never overlaps the bottom-right WhatsApp button).
 * Clicking Allow triggers the browser's native notification permission prompt and saves the subscription.
 */
export function PushPrompt() {
  const pathname = usePathname();
  const [visible, setVisible] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const isOrderRoute = pathname.startsWith("/order-received/") || pathname.startsWith("/orders/");

  React.useEffect(() => {
    if (isOrderRoute || !isPushSupported()) return;
    if (Notification.permission !== "default" || isPushPromptDismissed()) return;

    let cancelled = false;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetchPushConfig(controller.signal)
        .then((cfg) => {
          if (!cancelled && cfg.enabled && cfg.vapidPublicKey && Notification.permission === "default") {
            setVisible(true);
          }
        })
        .catch(() => {});
    }, 2200);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isOrderRoute]);

  if (!visible || isOrderRoute) return null;

  async function handleAllow() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await enableBrowserPush();
      setVisible(false);
      if (res.status === "enabled") {
        toast.success(t("push.store.enabledToast"));
      } else if (res.status === "denied") {
        dismissPushPrompt();
        toast.info(t("push.store.deniedToast"));
      }
    } catch {
      toast.error(t("push.store.errorToast"));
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

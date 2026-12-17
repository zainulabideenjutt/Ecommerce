"use client";

import * as React from "react";
import Bell from "lucide-react/icons/bell";
import CheckCircle2 from "lucide-react/icons/check-circle-2";
import { toast } from "sonner";
import { getOrderToken } from "@/client/orders-storage";
import { enableBrowserPush, fetchPushConfig, isPushSupported, syncPushForOrder } from "@/client/push";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { t } from "@/i18n";

/**
 * Inline order-specific push notification banner shown on /order-received/[number] and /orders/[number].
 * Links any granted browser subscription to this order automatically and offers a 1-tap Allow button otherwise.
 */
export function OrderPushCard({
  orderNumber,
  token,
  active = true,
}: {
  orderNumber: string;
  token?: string | null;
  active?: boolean;
}) {
  const [status, setStatus] = React.useState<"checking" | "default" | "granted" | "denied" | "hidden">("checking");
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!isPushSupported()) {
      setStatus("hidden");
      return;
    }
    const perm = Notification.permission;
    const resolvedToken = token ?? getOrderToken(orderNumber);

    if (perm === "granted") {
      setStatus("granted");
      void syncPushForOrder(orderNumber, resolvedToken);
      return;
    }
    if (!active) {
      setStatus("hidden");
      return;
    }
    if (perm === "denied") {
      setStatus("denied");
      return;
    }

    const controller = new AbortController();
    fetchPushConfig(controller.signal)
      .then((cfg) => {
        if (controller.signal.aborted) return;
        setStatus(cfg.enabled && cfg.vapidPublicKey ? "default" : "hidden");
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus("hidden");
      });
    return () => controller.abort();
  }, [orderNumber, token, active]);

  if (status === "checking" || status === "hidden") return null;

  if (status === "granted") {
    return (
      <div
        role="status"
        data-testid="order-push-active"
        className="flex items-center gap-2.5 rounded-xl bg-brand-soft px-4 py-3 text-sm text-brand-soft-foreground"
      >
        <CheckCircle2 aria-hidden className="size-4 shrink-0 text-brand" />
        <span>{t("push.store.orderActive", { number: orderNumber })}</span>
      </div>
    );
  }

  if (status === "denied") {
    return (
      <p className="rounded-xl bg-surface px-4 py-3 text-xs text-muted-foreground">
        {t("push.store.blockedHint")}
      </p>
    );
  }

  async function handleEnable() {
    if (busy) return;
    setBusy(true);
    try {
      const resolvedToken = token ?? getOrderToken(orderNumber);
      const res = await enableBrowserPush({ orderNumber, orderToken: resolvedToken });
      if (res.status === "enabled") {
        setStatus("granted");
        toast.success(t("push.store.enabledToast"));
      } else if (res.status === "denied") {
        setStatus("denied");
        toast.info(t("push.store.deniedToast"));
      } else {
        setStatus("hidden");
      }
    } catch {
      toast.error(t("push.store.errorToast"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-label={t("push.store.orderTitle", { number: orderNumber })}
      data-testid="order-push-card"
      className="flex flex-col justify-between gap-3 rounded-xl border bg-card p-4 shadow-card sm:flex-row sm:items-center sm:p-5"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand"
        >
          <Bell className="size-5" />
        </span>
        <div>
          <h2 className="text-sm font-semibold text-foreground">
            {t("push.store.orderTitle", { number: orderNumber })}
          </h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t("push.store.orderBody")}</p>
        </div>
      </div>
      <Button
        type="button"
        disabled={busy}
        onClick={() => void handleEnable()}
        data-testid="order-push-allow"
        className="min-h-11 shrink-0 lg:h-10 lg:min-h-0"
      >
        {busy ? <Spinner /> : <Bell aria-hidden className="size-4" />}
        {busy ? t("push.store.enabling") : t("push.store.orderAllow")}
      </Button>
    </section>
  );
}

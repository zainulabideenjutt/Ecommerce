"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import Check from "lucide-react/icons/check";
import Clock from "lucide-react/icons/clock";
import LoaderCircle from "lucide-react/icons/loader-circle";
import Lock from "lucide-react/icons/lock";
import PackageX from "lucide-react/icons/package-x";
import X from "lucide-react/icons/x";
import { toast } from "sonner";
import { trackPurchase } from "@/client/analytics";
import { StoreApiError } from "@/client/orders-api";
import { getOrderToken } from "@/client/orders-storage";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { CheckoutShell } from "@/components/store/checkout/checkout-page";
import { routes } from "@/components/store/links";
import { ItemThumb, paymentStatusLabel } from "@/components/store/orders/order-parts";
import { cancelOrder, fetchPaymentPage, startPayment } from "@/components/store/orders/orders-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { formatPKR } from "@/shared/money";
import type { OrderDetail, PaymentStatus } from "@/shared/orders";
import type { GatewayForm, OnlinePaymentMethod, PaymentPageState } from "@/shared/payments";

// FR-P.1–P.3, D1. Built from the Stitch screen "Zain Wear — Complete Your Payment (All States)":
// awaiting payment (method cards, pay, switch to COD, hold countdown), failed / unconfirmed banner,
// payment received, expired, order summary, and the "Taking you to JazzCash…" hand-off.
// The page only shows what the server says; an order is Paid only after the server verifies the gateway (FR-P.2).

type Loaded = { order: OrderDetail; payment: PaymentPageState };
type State = { status: "loading" } | { status: "ready"; data: Loaded } | { status: "notFound" } | { status: "error"; message: string };

const paymentBadge: Record<PaymentStatus, React.ComponentProps<typeof Badge>["variant"]> = {
  unpaid: "warning",
  paid: "success",
  failed: "destructive",
  refunded: "secondary",
};
const methodName = (m: OnlinePaymentMethod) => (m === "jazzcash" ? "JazzCash" : "Easypaisa");

/** Posts the gateway form from the page itself (NFR-8: the customer pays on the gateway's page). */
function submitGatewayForm(form: GatewayForm) {
  const el = document.createElement("form");
  el.method = "post";
  el.action = form.action;
  el.style.display = "none";
  for (const [name, value] of Object.entries(form.fields)) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    el.append(input);
  }
  document.body.append(el);
  el.submit();
}

function useMinutesLeft(expiresAt: number | null) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!expiresAt) return;
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [expiresAt]);
  return expiresAt ? Math.max(0, Math.ceil((expiresAt - now) / 60_000)) : null;
}

export function PayOrderPage({ orderNumber }: { orderNumber: string }) {
  const result = useSearchParams().get("result");
  const [state, setState] = React.useState<State>({ status: "loading" });
  const [token, setToken] = React.useState<string | null>(null);
  const [reload, setReload] = React.useState(0);

  React.useEffect(() => {
    const saved = getOrderToken(orderNumber);
    setToken(saved);
    const controller = new AbortController();
    fetchPaymentPage(orderNumber, saved, controller.signal)
      .then((data) => {
        setState({ status: "ready", data });
        trackPurchase(data.order); // NFR-11: only once paid (or switched to COD); once per order
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof StoreApiError && error.status === 404) setState({ status: "notFound" });
        else setState({ status: "error", message: error instanceof StoreApiError ? error.message : t("orders.ui.error.generic") });
      });
    return () => controller.abort();
  }, [orderNumber, reload]);

  if (state.status === "loading") {
    return (
      <CheckoutShell>
        <div className="mx-auto flex w-full max-w-lg flex-col gap-5 rounded-xl border bg-card p-5" aria-hidden>
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-14 w-full rounded-xl" />
          <Skeleton className="h-14 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
        </div>
      </CheckoutShell>
    );
  }

  if (state.status === "notFound") {
    return (
      <CheckoutShell>
        <div className="mx-auto flex w-full max-w-lg flex-col items-center gap-3 rounded-xl bg-surface px-6 py-12 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <PackageX aria-hidden className="size-6" />
          </span>
          <h1 className="font-heading text-xl font-semibold">{t("orders.ui.detail.notFoundTitle")}</h1>
          <p className="text-sm text-muted-foreground">{t("orders.ui.detail.notFoundBody")}</p>
          <Button asChild className="mt-2 min-h-11">
            <Link href={`${routes.trackOrder}?number=${encodeURIComponent(orderNumber)}`}>{t("orders.ui.recent.trackCta")}</Link>
          </Button>
        </div>
      </CheckoutShell>
    );
  }

  if (state.status === "error") {
    return (
      <CheckoutShell>
        <div
          role="alert"
          className="mx-auto flex w-full max-w-lg flex-wrap items-center justify-between gap-3 rounded-xl bg-destructive-soft p-5 text-destructive-soft-foreground"
        >
          <p className="text-sm font-medium">{state.message}</p>
          <Button type="button" variant="outline" className="min-h-11" onClick={() => setReload((n) => n + 1)}>
            {t("cart.error.retry")}
          </Button>
        </div>
      </CheckoutShell>
    );
  }

  return (
    <CheckoutShell>
      <PayOrderView
        data={state.data}
        token={token}
        result={result}
        onChange={(data) => setState({ status: "ready", data })}
        onReload={() => setReload((n) => n + 1)}
      />
    </CheckoutShell>
  );
}

function PayOrderView({
  data,
  token,
  result,
  onChange,
  onReload,
}: {
  data: Loaded;
  token: string | null;
  result: string | null;
  onChange: (data: Loaded) => void;
  onReload: () => void;
}) {
  const { order, payment } = data;
  const online = payment.choices.filter((c): c is typeof c & { method: OnlinePaymentMethod } => c.method !== "cod" && c.available);
  const cod = payment.choices.find((c) => c.method === "cod");
  const preferred = online.find((c) => c.method === order.paymentMethod)?.method ?? online[0]?.method ?? null;
  const [method, setMethod] = React.useState<OnlinePaymentMethod | null>(preferred);
  const [busy, setBusy] = React.useState<"pay" | "cod" | null>(null);
  const busyRef = React.useRef(false);
  const [redirect, setRedirect] = React.useState<{ form: GatewayForm; method: OnlinePaymentMethod } | null>(null);
  const minutesLeft = useMinutesLeft(payment.expiresAt);

  const shownMethod = (order.paymentMethod === "jazzcash" || order.paymentMethod === "easypaisa" ? order.paymentMethod : method) ?? "jazzcash";
  const amount = formatPKR(order.grandTotal);
  const isPaid = order.paymentStatus === "paid";
  const isCancelled = order.status === "cancelled";

  // The banner reflects the server's record of the last attempt; ?result=error means a return we couldn't verify.
  const banner =
    !payment.canPay
      ? null
      : payment.lastAttempt === "failed"
        ? { title: t("payments.ui.failedTitle"), body: payment.lastAttemptMessage ?? t("payments.ui.failedBody", { method: methodName(shownMethod) }), tone: "error" as const }
        : result === "error"
          ? { title: t("payments.ui.errorTitle"), body: t("payments.ui.errorBody"), tone: "error" as const }
          : payment.lastAttempt === "pending" || result === "pending"
            ? { title: t("payments.ui.pendingTitle", { method: methodName(shownMethod) }), body: t("payments.ui.pendingBody"), tone: "info" as const }
            : null;

  async function pay() {
    if (!method || busyRef.current) return;
    busyRef.current = true;
    setBusy("pay");
    try {
      const res = await startPayment(order.orderNumber, method, token);
      if (res.kind === "redirect") {
        setRedirect({ form: res.form, method });
        // Let the hand-off screen paint, then leave for the gateway's page.
        window.setTimeout(() => submitGatewayForm(res.form), 50);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("orders.ui.error.generic"));
      busyRef.current = false;
      setBusy(null);
      onReload();
    }
  }

  async function switchToCod() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy("cod");
    try {
      await startPayment(order.orderNumber, "cod", token);
      toast.success(t("payments.ui.codSwitched"));
      onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("orders.ui.error.generic"));
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }

  async function handleCancel() {
    const res = await cancelOrder(order.orderNumber, token, null);
    toast.success(t("orders.ui.cancel.done"));
    onChange({ order: res.order, payment: { ...payment, canPay: false, expiresAt: null, choices: [] } });
  }

  if (redirect) {
    return (
      <div className="mx-auto flex w-full max-w-lg flex-col items-center gap-4 rounded-xl border bg-card p-6 text-center" role="status">
        <span className="flex size-11 items-center justify-center rounded-full bg-brand-soft text-brand">
          <LoaderCircle aria-hidden className="size-6 animate-spin" />
        </span>
        <div className="flex flex-col gap-1">
          <p className="font-heading text-base font-semibold">{t("payments.ui.redirecting", { method: methodName(redirect.method) })}</p>
          <p className="text-xs text-muted-foreground">{t("payments.ui.redirectHint")}</p>
        </div>
        <Button type="button" variant="outline" className="min-h-11 w-full" onClick={() => submitGatewayForm(redirect.form)}>
          {t("payments.ui.continueTo", { method: methodName(redirect.method) })}
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-6">
      {payment.canPay ? (
        <section aria-labelledby="pay-title" className="flex flex-col gap-5 rounded-xl border bg-card p-5" data-testid="pay-awaiting">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium tabular-nums text-muted-foreground" data-testid="pay-order-number">
              {t("payments.ui.orderNumber", { number: order.orderNumber })}
            </span>
            <Badge variant={paymentBadge[order.paymentStatus]} data-testid="pay-payment-status">
              {paymentStatusLabel(order.paymentStatus)}
            </Badge>
          </div>

          <div className="flex flex-col gap-2">
            <h1 id="pay-title" className="font-heading text-2xl font-semibold tracking-tight">
              {t("payments.ui.title")}
            </h1>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm leading-relaxed text-muted-foreground">
                {t("payments.ui.lead", { amount, method: methodName(method ?? shownMethod) })}
              </p>
              {minutesLeft !== null ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-surface-mid px-2.5 py-1 text-xs font-medium tabular-nums text-muted-foreground" data-testid="pay-hold">
                  <Clock aria-hidden className="size-3.5" />
                  {t("payments.ui.heldFor", { minutes: minutesLeft })}
                </span>
              ) : null}
            </div>
          </div>

          {banner ? (
            <div
              role="alert"
              data-testid="pay-banner"
              className={cn(
                "flex items-start gap-3 rounded-xl border p-4",
                banner.tone === "error" ? "border-destructive/20 bg-destructive-soft text-destructive-soft-foreground" : "bg-info-soft text-info-soft-foreground",
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full",
                  banner.tone === "error" ? "bg-destructive text-destructive-foreground" : "bg-info text-background",
                )}
              >
                {banner.tone === "error" ? <X aria-hidden className="size-4" /> : <Clock aria-hidden className="size-4" />}
              </span>
              <div className="flex flex-col gap-1">
                <h2 className="text-sm font-semibold">{banner.title}</h2>
                <p className="text-xs leading-relaxed opacity-90">{banner.body}</p>
              </div>
            </div>
          ) : null}

          {online.length > 0 ? (
            <RadioGroup
              value={method ?? ""}
              onValueChange={(v) => setMethod(v as OnlinePaymentMethod)}
              aria-label={t("payments.ui.methodsLabel")}
              className="gap-2.5"
            >
              {online.map((choice) => {
                const id = `pay-method-${choice.method}`;
                return (
                  <label
                    key={choice.method}
                    htmlFor={id}
                    className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border bg-card px-4 py-3 transition-colors hover:bg-surface-lowest has-data-checked:border-2 has-data-checked:border-brand has-data-checked:bg-brand-soft/40"
                  >
                    <RadioGroupItem id={id} value={choice.method} className="data-checked:border-brand data-checked:bg-brand" />
                    <span className="text-sm font-medium leading-snug">{t(`payments.ui.method.${choice.method}`)}</span>
                  </label>
                );
              })}
            </RadioGroup>
          ) : null}

          <div className="flex flex-col gap-3 pt-1">
            {method ? (
              <Button type="button" size="lg" className="min-h-12 w-full tabular-nums" disabled={busy !== null} onClick={pay}>
                {busy === "pay" ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : null}
                {payment.lastAttempt === "failed" ? t("payments.ui.tryAgain") : t("payments.ui.payButton", { amount, method: methodName(method) })}
              </Button>
            ) : null}

            {cod ? (
              <div className="flex flex-col gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 w-full"
                  disabled={!cod.available || busy !== null}
                  onClick={switchToCod}
                >
                  {busy === "cod" ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : null}
                  {t("payments.ui.switchCod")}
                </Button>
                <p className="text-center text-xs text-muted-foreground" data-testid="pay-cod-hint">
                  {cod.available ? t("payments.ui.codHint") : cod.reason}
                </p>
              </div>
            ) : null}
          </div>

          <div className="flex items-start gap-2 pt-1 text-xs text-muted-foreground">
            <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
            <p className="leading-relaxed">{t("payments.ui.secureNote", { method: methodName(method ?? shownMethod) })}</p>
          </div>
        </section>
      ) : isPaid ? (
        <section aria-labelledby="pay-title" className="flex flex-col gap-5 rounded-xl border border-brand/25 bg-brand-soft p-5" data-testid="pay-paid">
          <div className="flex items-start gap-3.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand text-brand-foreground">
              <Check aria-hidden className="size-5" />
            </span>
            <div className="flex flex-col gap-1.5">
              <h1 id="pay-title" className="font-heading text-lg font-semibold tracking-tight">
                {t("payments.ui.paidTitle")}
              </h1>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {t("payments.ui.paidBody", { amount, method: methodName(shownMethod) })}
              </p>
            </div>
          </div>
          <OrderLinks orderNumber={order.orderNumber} />
        </section>
      ) : isCancelled ? (
        <section aria-labelledby="pay-title" className="flex flex-col gap-4 rounded-xl border bg-surface-mid p-5" data-testid="pay-cancelled">
          <div className="flex flex-col gap-1.5">
            <h1 id="pay-title" className="font-heading text-lg font-semibold tracking-tight">
              {t("payments.ui.expiredTitle")}
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">{payment.expired ? t("payments.ui.expiredBody") : t("payments.ui.cancelledBody")}</p>
          </div>
          <Button asChild variant="outline" className="min-h-11 w-full font-semibold">
            <Link href={routes.shop}>{t("payments.ui.shopAgain")}</Link>
          </Button>
        </section>
      ) : (
        <section aria-labelledby="pay-title" className="flex flex-col gap-5 rounded-xl border bg-card p-5" data-testid="pay-cod">
          <div className="flex flex-col gap-1.5">
            <h1 id="pay-title" className="font-heading text-lg font-semibold tracking-tight">
              {t("payments.ui.codTitle")}
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">{t("payments.ui.codBody", { amount })}</p>
          </div>
          <OrderLinks orderNumber={order.orderNumber} />
        </section>
      )}

      <section aria-labelledby="pay-summary" className="flex flex-col gap-5 rounded-xl border bg-card p-5">
        <h2 id="pay-summary" className="font-heading text-base font-semibold tracking-tight">
          {t("payments.ui.summaryTitle")}
        </h2>
        <ul className="flex flex-col gap-4">
          {order.items.map((item) => (
            <li key={item.id} className="flex items-center gap-3.5">
              <ItemThumb image={item.image} className="w-14" />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">{item.productName}</span>
                <span className="mt-0.5 text-xs text-muted-foreground">
                  {[item.variantLabel, t("payments.ui.qty", { qty: item.quantity })].filter(Boolean).join(" · ")}
                </span>
              </div>
              <span className="shrink-0 text-sm font-medium tabular-nums">{formatPKR(item.lineTotal)}</span>
            </li>
          ))}
        </ul>
        <dl className="flex flex-col gap-2.5 border-t pt-4 text-sm">
          <div className="flex items-center justify-between text-muted-foreground">
            <dt>{t("cart.summary.subtotal")}</dt>
            <dd className="tabular-nums text-foreground">{formatPKR(order.subtotal)}</dd>
          </div>
          <div className="flex items-center justify-between text-muted-foreground">
            <dt>{t("cart.summary.delivery")}</dt>
            <dd className={cn("tabular-nums", order.deliveryFee === 0 ? "font-medium text-brand" : "text-foreground")}>
              {order.deliveryFee === 0 ? t("payments.ui.free") : formatPKR(order.deliveryFee)}
            </dd>
          </div>
          {order.discountTotal > 0 ? (
            <div className="flex items-center justify-between text-muted-foreground">
              <dt>{t("cart.summary.discount")}</dt>
              <dd className="tabular-nums text-brand">-{formatPKR(order.discountTotal)}</dd>
            </div>
          ) : null}
          <div className="flex items-center justify-between border-t pt-2.5 text-base font-semibold">
            <dt>{t("cart.summary.total")}</dt>
            <dd className="tabular-nums" data-testid="pay-order-total">
              {amount}
            </dd>
          </div>
        </dl>
      </section>

      {order.canCancel && !isPaid ? (
        <div className="flex justify-center">
          <ConfirmDialog
            trigger={
              <Button type="button" variant="ghost" className="min-h-11 text-xs text-muted-foreground hover:text-destructive">
                {t("orders.ui.cancel.button")}
              </Button>
            }
            title={t("orders.ui.cancel.title", { number: order.orderNumber })}
            description={t("orders.ui.cancel.body")}
            confirmLabel={t("orders.ui.cancel.confirm")}
            pendingLabel={t("orders.ui.cancel.pending")}
            cancelLabel={t("orders.ui.cancel.keep")}
            danger
            onConfirm={handleCancel}
          />
        </div>
      ) : null}
    </div>
  );
}

function OrderLinks({ orderNumber }: { orderNumber: string }) {
  return (
    <div className="flex flex-col gap-2.5 sm:flex-row">
      <Button asChild className="min-h-11 flex-1 font-semibold">
        <Link href={`/orders/${encodeURIComponent(orderNumber)}`}>{t("payments.ui.viewOrder")}</Link>
      </Button>
      <Button asChild variant="ghost" className="min-h-11 flex-1">
        <Link href={routes.shop}>{t("payments.ui.continueShopping")}</Link>
      </Button>
    </div>
  );
}

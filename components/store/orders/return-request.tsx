"use client";

import * as React from "react";
import ArrowLeft from "lucide-react/icons/arrow-left";
import Camera from "lucide-react/icons/camera";
import Clock from "lucide-react/icons/clock";
import Minus from "lucide-react/icons/minus";
import PackageX from "lucide-react/icons/package-x";
import Plus from "lucide-react/icons/plus";
import X from "lucide-react/icons/x";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { StoreApiError } from "@/client/orders-api";
import { getOrderToken } from "@/client/orders-storage";
import { ItemThumb } from "@/components/store/orders/order-parts";
import { fetchOrderDetail, submitReturnRequest } from "@/components/store/orders/orders-client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/i18n";
import { formatDate } from "@/shared/format";
import { formatPKR } from "@/shared/money";
import type { OrderDetail } from "@/shared/orders";
import { DAY_MS, RETURN_PHOTO_MAX_BYTES, RETURN_REASONS, type ReturnReason, type ReturnType } from "@/shared/returns";

// FR-R.4: the customer asks for a return or exchange within the admin-set window, with a reason and
// an optional photo (Stitch "Zain Wear — Request a Return or Exchange"). The server enforces every rule.

type State = { status: "loading" } | { status: "ready"; order: OrderDetail } | { status: "notFound" } | { status: "error"; message: string };

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

export function ReturnRequestView({ orderNumber }: { orderNumber: string }) {
  const router = useRouter();
  const [state, setState] = React.useState<State>({ status: "loading" });
  const [token, setToken] = React.useState<string | null>(null);
  const [type, setType] = React.useState<ReturnType>("return");
  const [picked, setPicked] = React.useState<Record<number, number>>({});
  const [reason, setReason] = React.useState<ReturnReason | "">("");
  const [details, setDetails] = React.useState("");
  const [photo, setPhoto] = React.useState<File | null>(null);
  const [preview, setPreview] = React.useState<string | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const orderHref = `/orders/${encodeURIComponent(orderNumber)}`;

  React.useEffect(() => {
    const saved = getOrderToken(orderNumber);
    setToken(saved);
    const controller = new AbortController();
    fetchOrderDetail(orderNumber, saved, controller.signal)
      .then((order) => {
        setState({ status: "ready", order });
        if (order.items.length === 1) setPicked({ [order.items[0]!.id]: 1 });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof StoreApiError && error.status === 404) setState({ status: "notFound" });
        else setState({ status: "error", message: error instanceof StoreApiError ? error.message : t("orders.ui.error.generic") });
      });
    return () => controller.abort();
  }, [orderNumber]);

  React.useEffect(() => {
    if (!photo) return setPreview(null);
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const back = (
    <Link href={orderHref} className="inline-flex min-h-11 w-fit items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground">
      <ArrowLeft aria-hidden className="size-4" />
      {t("returns.store.backToOrder")}
    </Link>
  );

  if (state.status === "loading") {
    return (
      <Shell back={back}>
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-9 w-72 max-w-full" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-40 w-full" />
      </Shell>
    );
  }
  if (state.status === "notFound" || state.status === "error") {
    return (
      <Shell back={back}>
        <div className="flex flex-col items-center gap-3 rounded-xl bg-surface px-6 py-12 text-center">
          <PackageX aria-hidden className="size-8 text-muted-foreground" />
          <h1 className="font-heading text-xl font-semibold">{state.status === "notFound" ? t("orders.ui.detail.notFoundTitle") : t("orders.ui.error.generic")}</h1>
          {state.status === "error" ? <p className="text-sm text-muted-foreground">{state.message}</p> : null}
        </div>
      </Shell>
    );
  }

  const { order } = state;
  const info = order.returns;
  const caption = [t("orders.ui.orderNumber", { number: order.orderNumber }), order.deliveredAt ? t("returns.store.deliveredOn", { date: formatDate(order.deliveredAt) }) : null]
    .filter(Boolean)
    .join(" · ");

  if (!info.canRequest) {
    const req = info.request;
    return (
      <Shell back={back}>
        <p className="text-sm text-muted-foreground">{caption}</p>
        <h1 className="font-heading text-3xl font-semibold tracking-tight">{t("returns.store.title")}</h1>
        <div role="status" className="flex flex-col gap-2 rounded-xl bg-surface p-5 text-sm" data-testid="return-unavailable">
          {req && req.status !== "rejected" ? (
            <>
              <p className="font-semibold">{t("returns.store.alreadyTitle", { type: t(`returns.type.${req.type}`), status: req.statusLabel.toLowerCase() })}</p>
              <p className="text-muted-foreground">{t("returns.store.alreadyBody")}</p>
            </>
          ) : (
            <p className="text-muted-foreground">{t("returns.server.windowClosed", { days: info.windowDays })}</p>
          )}
        </div>
        <Button asChild variant="outline" className="min-h-11 w-fit">
          <Link href={orderHref}>{t("returns.store.backToOrder")}</Link>
        </Button>
      </Shell>
    );
  }

  const daysLeft = Math.max(1, Math.ceil(((info.deadline ?? 0) - Date.now()) / DAY_MS));
  const toggle = (id: number, on: boolean) =>
    setPicked((p) => {
      const next = { ...p };
      if (on) next[id] = 1;
      else delete next[id];
      return next;
    });
  const setQty = (id: number, q: number, max: number) => setPicked((p) => ({ ...p, [id]: Math.min(max, Math.max(1, q)) }));

  function pickPhoto(file: File | undefined) {
    setErrors((e) => ({ ...e, photo: "" }));
    if (!file) return;
    if (!PHOTO_TYPES.includes(file.type)) return setErrors((e) => ({ ...e, photo: t("returns.server.photoType") }));
    if (file.size > RETURN_PHOTO_MAX_BYTES) return setErrors((e) => ({ ...e, photo: t("returns.server.photoTooLarge") }));
    setPhoto(file);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const items = Object.entries(picked).map(([id, quantity]) => ({ orderItemId: Number(id), quantity }));
    const next: Record<string, string> = {};
    if (items.length === 0) next.items = t("returns.store.pickItem");
    if (!reason) next.reason = t("returns.store.pickReason");
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      await submitReturnRequest(order.orderNumber, { type, items, reason: reason as ReturnReason, details: details.trim() || null }, photo, token);
      toast.success(t("returns.store.sent"));
      router.push(orderHref);
    } catch (error) {
      if (error instanceof StoreApiError) {
        setErrors(error.fields);
        setFormError(error.message);
      } else setFormError(t("orders.ui.error.generic"));
      setBusy(false);
    }
  }

  return (
    <Shell back={back}>
      <p className="text-sm text-muted-foreground">{caption}</p>
      <h1 className="font-heading text-3xl font-semibold tracking-tight">{t("returns.store.title")}</h1>
      <p className="text-base leading-relaxed text-muted-foreground">{t("returns.store.lead", { days: info.windowDays })}</p>
      <span className="inline-flex w-fit items-center gap-2 rounded-full bg-brand-soft px-3 py-1.5 text-sm font-medium text-brand-soft-foreground" data-testid="return-days-left">
        <Clock aria-hidden className="size-4" />
        {daysLeft === 1 ? t("returns.store.dayLeft") : t("returns.store.daysLeft", { days: daysLeft })}
      </span>

      <form noValidate onSubmit={(e) => void submit(e)} className="mt-4 flex flex-col gap-8">
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 font-semibold">{t("returns.store.whatLabel")}</legend>
          <RadioGroup value={type} onValueChange={(v) => setType(v as ReturnType)} className="gap-3">
            {(["return", "exchange"] as const).map((value) => (
              <label
                key={value}
                htmlFor={`return-type-${value}`}
                className="flex min-h-16 cursor-pointer items-center gap-4 rounded-xl border bg-card px-4 py-4 transition-colors has-data-checked:border-2 has-data-checked:border-brand"
              >
                <RadioGroupItem id={`return-type-${value}`} value={value} className="data-checked:border-brand data-checked:bg-brand" />
                <span className="flex flex-col">
                  <span className="font-semibold">{t(`returns.type.${value}`)}</span>
                  <span className="text-sm text-muted-foreground">{t(`returns.store.typeHint.${value}`)}</span>
                </span>
              </label>
            ))}
          </RadioGroup>
        </fieldset>

        <fieldset className="flex flex-col gap-3" aria-describedby={errors.items ? "return-items-error" : undefined}>
          <legend className="mb-3 font-semibold">{t("returns.store.whichLabel")}</legend>
          <ul className="flex flex-col divide-y rounded-xl border bg-card">
            {order.items.map((item) => {
              const qty = picked[item.id];
              const id = `return-item-${item.id}`;
              return (
                <li key={item.id} className="flex flex-col gap-3 p-4">
                  <div className="flex items-start gap-4">
                    <Checkbox id={id} checked={qty !== undefined} onCheckedChange={(v) => toggle(item.id, v === true)} className="relative mt-1 size-5 after:absolute after:-inset-3 data-checked:border-brand data-checked:bg-brand" />
                    <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer gap-3">
                      <ItemThumb image={item.image} className="w-14 sm:w-16" />
                      <span className="flex min-w-0 flex-col gap-1">
                        <span className="font-medium">
                          {item.productName}
                          {item.variantLabel ? ` — ${item.variantLabel}` : ""}
                        </span>
                        <span className="font-semibold tabular-nums">{formatPKR(item.unitPrice)}</span>
                      </span>
                    </label>
                  </div>
                  {qty !== undefined ? (
                    <div className="flex items-center justify-between gap-3 pl-9">
                      <span className="text-sm text-muted-foreground">{t(type === "exchange" ? "returns.store.qtyExchange" : "returns.store.qtyReturn")}</span>
                      <div className="inline-flex items-center rounded-lg border">
                        <Button type="button" variant="ghost" size="icon" className="size-11" onClick={() => setQty(item.id, qty - 1, item.quantity)} disabled={qty <= 1} aria-label={t("returns.store.less", { name: item.productName })}>
                          <Minus />
                        </Button>
                        <span className="w-8 text-center tabular-nums" aria-live="polite">
                          {qty}
                        </span>
                        <Button type="button" variant="ghost" size="icon" className="size-11" onClick={() => setQty(item.id, qty + 1, item.quantity)} disabled={qty >= item.quantity} aria-label={t("returns.store.more", { name: item.productName })}>
                          <Plus />
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {errors.items ? (
            <p id="return-items-error" role="alert" className="text-sm text-destructive">
              {errors.items}
            </p>
          ) : null}
        </fieldset>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 font-semibold">{t("returns.store.reasonLabel")}</legend>
          <Field data-invalid={errors.reason ? true : undefined}>
            <FieldLabel htmlFor="return-reason" className="font-normal text-muted-foreground">
              {t("returns.store.chooseReason")}
            </FieldLabel>
            <Select value={reason} onValueChange={(v) => setReason(v as ReturnReason)}>
              <SelectTrigger id="return-reason" className="h-12 w-full" aria-invalid={errors.reason ? true : undefined}>
                <SelectValue placeholder={t("returns.store.selectReason")} />
              </SelectTrigger>
              <SelectContent>
                {RETURN_REASONS.map((r) => (
                  <SelectItem key={r} value={r} className="min-h-11">
                    {t(`returns.reason.${r}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.reason ? <FieldError role="alert">{errors.reason}</FieldError> : null}
          </Field>
          <Textarea
            id="return-details"
            aria-label={t("returns.store.moreLabel")}
            placeholder={t("returns.store.morePlaceholder")}
            rows={3}
            maxLength={1000}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
          />
        </fieldset>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 font-semibold">{t("returns.store.photoLabel")}</legend>
          <input ref={fileRef} id="return-photo" type="file" accept={PHOTO_TYPES.join(",")} className="sr-only" onChange={(e) => pickPhoto(e.target.files?.[0])} />
          {photo && preview ? (
            <div className="flex items-center gap-3 rounded-xl border bg-card p-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- local preview of the chosen file */}
              <img src={preview} alt="" className="size-16 rounded-lg object-cover" />
              <span className="min-w-0 flex-1 truncate text-sm">{photo.name}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-11"
                aria-label={t("returns.store.removePhoto")}
                onClick={() => {
                  setPhoto(null);
                  if (fileRef.current) fileRef.current.value = "";
                }}
              >
                <X />
              </Button>
            </div>
          ) : (
            <label
              htmlFor="return-photo"
              className="flex min-h-36 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed bg-card px-4 py-6 text-center transition-colors hover:bg-surface focus-within:ring-3 focus-within:ring-ring/50"
            >
              <Camera aria-hidden className="size-7 text-muted-foreground" />
              <span className="font-medium">{t("returns.store.addPhoto")}</span>
              <span className="text-sm text-muted-foreground">{t("returns.store.photoHint")}</span>
            </label>
          )}
          {errors.photo ? (
            <p role="alert" className="text-sm text-destructive">
              {errors.photo}
            </p>
          ) : null}
        </fieldset>

        <div className="flex flex-col gap-3">
          {formError ? (
            <p role="alert" className="rounded-lg bg-destructive-soft px-4 py-3 text-sm text-destructive-soft-foreground">
              {formError}
            </p>
          ) : null}
          <Button type="submit" size="lg" className="h-12 w-full text-base" disabled={busy}>
            {busy ? t("returns.store.sending") : t("returns.store.submit")}
          </Button>
          <p className="text-center text-sm text-muted-foreground">{t("returns.store.policyNote")}</p>
        </div>
      </form>
    </Shell>
  );
}

function Shell({ back, children }: { back: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4 px-4 py-6 sm:px-6 lg:py-10">
      {back}
      {children}
    </div>
  );
}

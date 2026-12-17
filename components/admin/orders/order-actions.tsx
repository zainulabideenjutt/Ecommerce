"use client";

import Ban from "lucide-react/icons/ban";
import Check from "lucide-react/icons/check";
import ChevronRight from "lucide-react/icons/chevron-right";
import Package from "lucide-react/icons/package";
import PackageCheck from "lucide-react/icons/package-check";
import ShieldX from "lucide-react/icons/shield-x";
import Truck from "lucide-react/icons/truck";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { adminOrdersApi, errorText } from "@/client/admin-orders";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { FormField } from "@/components/admin/form-field";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { t, type MessageKey } from "@/i18n";
import type { AdminStatusTarget } from "@/shared/admin-orders";
import { formatPKR } from "@/shared/money";

// Order actions shared by the orders list, pending queue and detail page (FR-A3.2, FR-C.1).
// Each one calls the API, shows a toast and refreshes the server-rendered page.

/** FR-C.1: record how the customer was reached, then confirm. Popover, not a modal. */
export function ConfirmOrderButton({
  orderId,
  orderNumber,
  size,
  className,
}: {
  orderId: number;
  orderNumber: string;
  size?: "sm";
  className?: string;
}) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [via, setVia] = useState<"" | "call" | "whatsapp">("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!via) return setError(t("adminOrders.ui.confirm.viaRequired"));
    setBusy(true);
    setError(null);
    try {
      await adminOrdersApi.confirm(orderId, { via, note: note.trim() || null });
      toast.success(t("adminOrders.ui.confirm.done", { number: orderNumber }));
      setOpen(false);
      setVia("");
      setNote("");
      router.refresh();
    } catch (e) {
      setError(errorText(e, t("adminOrders.ui.actionFailed")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Popover open={open} onOpenChange={(o) => (busy ? null : (setOpen(o), setError(null)))}>
      <PopoverTrigger asChild>
        <Button size={size} className={className}>
          <Check aria-hidden />
          {t("adminOrders.ui.confirm.button")}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)]">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <FieldGroup className="gap-4">
            <PopoverHeader>
              <PopoverTitle>{t("adminOrders.ui.confirm.title", { number: orderNumber })}</PopoverTitle>
              <PopoverDescription>{t("adminOrders.ui.confirm.description")}</PopoverDescription>
            </PopoverHeader>
            <Field>
              <FieldLabel id={`${id}-via`}>{t("adminOrders.ui.confirm.via")}</FieldLabel>
              <ToggleGroup
                type="single"
                variant="outline"
                spacing={2}
                aria-labelledby={`${id}-via`}
                value={via}
                onValueChange={(v) => setVia(v as typeof via)}
                className="w-full"
              >
                <ToggleGroupItem
                  value="call"
                  className="flex-1 data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                >
                  {t("adminOrders.ui.via.call")}
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="whatsapp"
                  className="flex-1 data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                >
                  {t("adminOrders.ui.via.whatsapp")}
                </ToggleGroupItem>
              </ToggleGroup>
            </Field>
            <FormField id={`${id}-note`} label={t("adminOrders.ui.note")}>
              <Textarea
                id={`${id}-note`}
                rows={2}
                maxLength={500}
                placeholder={t("adminOrders.ui.confirm.notePlaceholder")}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </FormField>
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <Button type="submit" disabled={busy} className="w-full">
              {busy ? <Spinner /> : null}
              {t("adminOrders.ui.confirm.submit")}
            </Button>
          </FieldGroup>
        </form>
      </PopoverContent>
    </Popover>
  );
}

const statusActionKeys: Record<AdminStatusTarget, MessageKey> = {
  packed: "adminOrders.ui.status.markPacked",
  shipped: "adminOrders.ui.status.markShipped",
  delivered: "adminOrders.ui.status.markDelivered",
};

const statusIcons = {
  packed: Package,
  shipped: Truck,
  delivered: PackageCheck,
} satisfies Record<AdminStatusTarget, typeof Package>;

const statusConfirmTitleKeys: Record<AdminStatusTarget, MessageKey> = {
  packed: "adminOrders.ui.status.confirmTitle.packed",
  shipped: "adminOrders.ui.status.confirmTitle.shipped",
  delivered: "adminOrders.ui.status.confirmTitle.delivered",
};

const statusConfirmDescriptionKeys: Record<AdminStatusTarget, MessageKey> = {
  packed: "adminOrders.ui.status.confirmDescription.packed",
  shipped: "adminOrders.ui.status.confirmDescription.shipped",
  delivered: "adminOrders.ui.status.confirmDescription.delivered",
};

/** Manual Stage 1 moves: packed → shipped → delivered, each gated by a confirmation dialog. */
export function StatusButtons({
  orderId,
  orderNumber,
  targets,
  className,
  variant = "ghost",
  chevron = true,
}: {
  orderId: number;
  orderNumber: string;
  targets: AdminStatusTarget[];
  className?: string;
  variant?: "ghost" | "default";
  chevron?: boolean;
}) {
  const router = useRouter();
  if (!targets.length) return null;

  async function move(to: AdminStatusTarget) {
    try {
      const { order } = await adminOrdersApi.changeStatus(orderId, { to });
      toast.success(t("adminOrders.ui.status.done", { status: order.statusLabel }));
      router.refresh();
    } catch (e) {
      throw new Error(errorText(e, t("adminOrders.ui.actionFailed")));
    }
  }

  return (
    <>
      {targets.map((to) => {
        const Icon = statusIcons[to];
        const label = t(statusActionKeys[to]);
        return (
          <ConfirmDialog
            key={to}
            trigger={
              <Button
                type="button"
                variant={variant}
                className={cn(
                  variant === "ghost"
                    ? "h-11 w-full justify-between rounded-xl bg-surface px-4 text-sm font-medium text-foreground hover:bg-surface-mid dark:hover:bg-surface-mid lg:h-10"
                    : "h-11 w-full justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-brand-foreground hover:bg-brand/90",
                  className,
                )}
              >
                <span className="inline-flex items-center gap-2">
                  <Icon aria-hidden className="size-4 shrink-0" />
                  <span>{label}</span>
                </span>
                {chevron ? <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" /> : null}
              </Button>
            }
            title={t(statusConfirmTitleKeys[to], { number: orderNumber })}
            description={t(statusConfirmDescriptionKeys[to], { number: orderNumber })}
            confirmLabel={label}
            pendingLabel={t("adminOrders.ui.status.pending")}
            cancelLabel={t("adminOrders.ui.status.cancel")}
            onConfirm={() => move(to)}
          />
        );
      })}
    </>
  );
}

/** Cancel before shipping, with a reason (restores stock on the server). */
export function CancelOrderButton({
  orderId,
  orderNumber,
  paidAmount = 0,
  size,
  className,
}: {
  orderId: number;
  orderNumber: string;
  /** Paisa already paid online; the dialog then reminds staff to refund it. */
  paidAmount?: number;
  size?: "sm";
  className?: string;
}) {
  const router = useRouter();
  const id = useId();
  const [reason, setReason] = useState("");
  return (
    <ConfirmDialog
      trigger={
        <Button variant="ghost" size={size} className={className ?? "bg-destructive-soft text-destructive-soft-foreground hover:bg-destructive-soft/80"}>
          <Ban aria-hidden />
          {t("adminOrders.ui.cancel.button")}
        </Button>
      }
      title={t("adminOrders.ui.cancel.title")}
      description={
        paidAmount > 0
          ? t("adminOrders.ui.cancel.descriptionPaid", { number: orderNumber, amount: formatPKR(paidAmount) })
          : t("adminOrders.ui.cancel.description", { number: orderNumber })
      }
      confirmLabel={t("adminOrders.ui.cancel.button")}
      pendingLabel={t("adminOrders.ui.cancel.pending")}
      cancelLabel={t("adminOrders.ui.cancel.keep")}
      danger
      onConfirm={async () => {
        if (reason.trim().length < 3) throw new Error(t("adminOrders.ui.cancel.reasonRequired"));
        try {
          await adminOrdersApi.cancel(orderId, { reason: reason.trim() });
        } catch (e) {
          throw new Error(errorText(e, t("adminOrders.ui.actionFailed")));
        }
        toast.success(t("adminOrders.ui.cancel.done", { number: orderNumber }));
        setReason("");
        router.refresh();
      }}
    >
      <FormField id={`${id}-reason`} label={t("adminOrders.ui.reason")}>
        <Textarea
          id={`${id}-reason`}
          rows={2}
          maxLength={300}
          placeholder={t("adminOrders.ui.cancel.reasonPlaceholder")}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </FormField>
    </ConfirmDialog>
  );
}

/** FR-A4.2: Staff and Admin can add the order's phone to the COD blacklist (quick Popover). */
export function BlacklistNumberButton({ phone }: { phone: string }) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (reason.trim().length < 3) return setError(t("adminOrders.ui.blacklist.reasonRequired"));
    setBusy(true);
    setError(null);
    try {
      await adminOrdersApi.addToBlacklist({ phone, reason: reason.trim() });
      toast.success(t("adminOrders.ui.blacklist.added"));
      setOpen(false);
      setReason("");
      router.refresh();
    } catch (e) {
      setError(errorText(e, t("adminOrders.ui.actionFailed")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Popover open={open} onOpenChange={(o) => (busy ? null : (setOpen(o), setError(null)))}>
      <PopoverTrigger asChild>
        <Button variant="ghost" className="h-11 w-full bg-destructive-soft/70 text-destructive-soft-foreground hover:bg-destructive-soft lg:h-10">
          <ShieldX aria-hidden />
          {t("adminOrders.ui.blacklist.button")}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)]">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <FieldGroup className="gap-4">
            <PopoverHeader>
              <PopoverTitle>{t("adminOrders.ui.blacklist.title")}</PopoverTitle>
              <PopoverDescription>{t("adminOrders.ui.blacklist.description")}</PopoverDescription>
            </PopoverHeader>
            <FormField id={`${id}-reason`} label={t("adminOrders.ui.reason")} errors={error ? [error] : []}>
              <Textarea
                id={`${id}-reason`}
                rows={2}
                maxLength={300}
                placeholder={t("adminOrders.ui.blacklist.reasonPlaceholder")}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </FormField>
            <Button
              type="submit"
              variant="danger"
              disabled={busy}
              className="w-full"
            >
              {busy ? <Spinner /> : null}
              {t("adminOrders.ui.blacklist.submit")}
            </Button>
          </FieldGroup>
        </form>
      </PopoverContent>
    </Popover>
  );
}

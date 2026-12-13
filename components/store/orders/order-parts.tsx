import Link from "next/link";
import Package from "lucide-react/icons/package";
import * as React from "react";
import { Badge } from "@/components/ui/badge";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Skeleton } from "@/components/ui/skeleton";
import { t, type MessageKey } from "@/i18n";
import { formatPKR } from "@/shared/money";
import type { OrderStatus, PaymentStatus } from "@/shared/orders";
import type { StorefrontProductImage } from "@/shared/storefront";

// Small presentational parts shared by checkout and the guest order pages.

/** What the cancel dialog promises: a refund when the order is already paid. */
export const cancelText = (order: { paymentStatus: PaymentStatus; grandTotal: number }): string =>
  order.paymentStatus === "paid" && order.grandTotal > 0
    ? t("orders.ui.cancel.bodyPaid", { amount: formatPKR(order.grandTotal) })
    : t("orders.ui.cancel.body");

export function StorePageShell({
  crumbs,
  children,
}: {
  crumbs: { label: string; href?: string }[];
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-12 lg:py-8">
      <Breadcrumb>
        <BreadcrumbList className="text-xs">
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link href="/">{t("nav.home")}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          {crumbs.map((c) => (
            <React.Fragment key={c.label}>
              <BreadcrumbSeparator>/</BreadcrumbSeparator>
              <BreadcrumbItem>
                {c.href ? (
                  <BreadcrumbLink asChild>
                    <Link href={c.href}>{c.label}</Link>
                  </BreadcrumbLink>
                ) : (
                  <BreadcrumbPage>{c.label}</BreadcrumbPage>
                )}
              </BreadcrumbItem>
            </React.Fragment>
          ))}
        </BreadcrumbList>
      </Breadcrumb>
      {children}
    </div>
  );
}

export function PageShellSkeleton({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-12 lg:py-8" aria-hidden>
      <div className="flex items-center gap-2">
        <Skeleton className="h-4 w-12" />
        <Skeleton className="h-4 w-3" />
        <Skeleton className="h-4 w-20" />
      </div>
      <Skeleton className="h-8 w-56 sm:h-9" />
      {children}
    </div>
  );
}

const statusVariant: Record<OrderStatus, React.ComponentProps<typeof Badge>["variant"]> = {
  pending_confirmation: "warning",
  confirmed: "info",
  packed: "info",
  shipped: "brand",
  delivered: "success",
  cancelled: "destructive",
  returned: "secondary",
  refunded: "secondary",
};

export function OrderStatusBadge({
  status,
  label,
  testId,
}: {
  status: OrderStatus;
  label: string;
  testId?: string;
}) {
  return (
    <Badge variant={statusVariant[status]} data-testid={testId} data-status={status}>
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {label}
    </Badge>
  );
}

const paymentStatusKeys: Record<PaymentStatus, MessageKey> = {
  unpaid: "orders.ui.paymentStatus.unpaid",
  paid: "orders.ui.paymentStatus.paid",
  failed: "orders.ui.paymentStatus.failed",
  refunded: "orders.ui.paymentStatus.refunded",
};

export function paymentStatusLabel(status: PaymentStatus): string {
  return t(paymentStatusKeys[status]);
}

export function SummaryRow({
  label,
  children,
  testId,
}: {
  label: string;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium tabular-nums" data-testid={testId}>
        {children}
      </dd>
    </div>
  );
}

export function ItemThumb({
  image,
  className = "w-14 sm:w-16",
  sizes = "64px",
}: {
  image: StorefrontProductImage | null;
  className?: string;
  sizes?: string;
}) {
  return (
    <span className={`block aspect-square shrink-0 overflow-hidden rounded-lg bg-muted ${className}`}>
      {image ? (
        <img
          src={image.src}
          srcSet={image.srcSet}
          sizes={sizes}
          alt=""
          width={image.width ?? undefined}
          height={image.height ?? undefined}
          loading="lazy"
          className="size-full object-cover"
        />
      ) : (
        <span className="flex size-full items-center justify-center text-muted-foreground">
          <Package aria-hidden className="size-5" />
        </span>
      )}
    </span>
  );
}

export function SectionCard({
  title,
  children,
  className = "",
  titleId,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
  titleId?: string;
}) {
  return (
    <section aria-labelledby={titleId} className={`flex flex-col gap-4 rounded-xl bg-card p-4 shadow-card sm:p-5 ${className}`}>
      <h2 id={titleId} className="font-heading text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

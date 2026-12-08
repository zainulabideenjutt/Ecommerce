import MapPin from "lucide-react/icons/map-pin";
import Plus from "lucide-react/icons/plus";
import Ticket from "lucide-react/icons/ticket";
import Truck from "lucide-react/icons/truck";
import Link from "next/link";
import { rupeesText } from "@/client/admin-api";
import { CouponsList } from "@/components/admin/coupons/coupons-list";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { t } from "@/i18n";
import type { DeliverySettings } from "@/shared/content";
import type { AdminCouponRow } from "@/shared/coupons";
import { formatPKR } from "@/shared/money";

const COPY = {
  deliveryTitle: "Delivery Rules",
  deliverySubtitle: "Nationwide shipping thresholds and COD city coverage.",
  charge: "Charge for delivery",
  freeAbove: "Free delivery above (Rs.)",
  freeAboveHint: "Calculated on subtotal before coupon",
  activePolicy: "Active policy",
  freeEverywhere: "Free delivery all over Pakistan",
  freeOver: "Free above {amount}",
  cityFee: "Delivery fee by city",
  codCities: "Pakistani cities COD",
  activeCities: "{count} active cities",
  editDelivery: "Edit delivery rules",
  couponsSubtitle: "Manage promotional codes, minimum spend rules, and usage limits.",
} as const;

// Read-only views of Delivery & Cities and Coupons, so the whole money setup is visible on one page.
export function PaymentSummaries({
  delivery,
  codCityCount,
  coupons,
}: {
  delivery: DeliverySettings;
  codCityCount: number;
  coupons: AdminCouponRow[];
}) {
  const policy = !delivery.chargeEnabled
    ? COPY.freeEverywhere
    : delivery.freeAboveEnabled && delivery.freeAboveAmount
      ? COPY.freeOver.replace("{amount}", formatPKR(delivery.freeAboveAmount))
      : COPY.cityFee;

  return (
    <>
      <Card>
        <CardContent className="flex flex-col gap-6 lg:px-8 lg:py-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-surface-mid">
                <Truck aria-hidden className="size-5" />
              </div>
              <div>
                <h2 className="text-lg font-semibold tracking-tight">{COPY.deliveryTitle}</h2>
                <p className="mt-0.5 text-sm text-muted-foreground">{COPY.deliverySubtitle}</p>
              </div>
            </div>
            <div className="flex min-h-11 items-center gap-3 rounded-lg bg-surface px-4 text-sm font-medium">
              <span id="payments-delivery-charge">{COPY.charge}</span>
              <Switch aria-labelledby="payments-delivery-charge" checked={delivery.chargeEnabled} disabled />
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <label htmlFor="payments-free-above" className="text-sm font-medium">
                {COPY.freeAbove}
              </label>
              <Input
                id="payments-free-above"
                readOnly
                value={delivery.freeAboveEnabled ? rupeesText(delivery.freeAboveAmount) : "—"}
              />
              <p className="text-xs text-muted-foreground">{COPY.freeAboveHint}</p>
            </div>
            <dl className="flex flex-col justify-center gap-3 rounded-xl bg-surface p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-muted-foreground">{COPY.activePolicy}</dt>
                <dd>
                  <Badge className="h-auto bg-brand-container py-1 whitespace-normal text-brand-container-foreground">{policy}</Badge>
                </dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-muted-foreground">{COPY.codCities}</dt>
                <dd className="flex items-center gap-1.5 font-semibold tabular-nums">
                  <MapPin aria-hidden className="size-4 text-brand" />
                  {COPY.activeCities.replace("{count}", String(codCityCount))}
                </dd>
              </div>
            </dl>
          </div>
          <Link
            href="/admin/settings/delivery"
            className="inline-flex min-h-11 w-fit items-center text-sm font-semibold text-brand underline-offset-4 hover:underline lg:min-h-0"
          >
            {COPY.editDelivery}
          </Link>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col gap-6 lg:px-8 lg:py-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-surface-mid">
                <Ticket aria-hidden className="size-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold tracking-tight">{t("admin.coupons.title")}</h2>
                  <Link
                    href="/admin/settings/coupons"
                    className="inline-flex min-h-11 items-center text-sm font-semibold text-brand underline-offset-4 hover:underline lg:min-h-0"
                  >
                    {t("settings.tabs.allCoupons")}
                  </Link>
                </div>
                <p className="mt-0.5 text-sm text-muted-foreground">{COPY.couponsSubtitle}</p>
              </div>
            </div>
            <Button className="bg-foreground text-background hover:bg-foreground/85" asChild>
              <Link href="/admin/coupons/new?from=settings">
                <Plus aria-hidden />
                {t("admin.coupons.new")}
              </Link>
            </Button>
          </div>
          <CouponsList coupons={coupons} fromSettings />
        </CardContent>
      </Card>
    </>
  );
}

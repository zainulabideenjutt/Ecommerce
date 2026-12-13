"use client";

import ChevronRight from "lucide-react/icons/chevron-right";
import Plus from "lucide-react/icons/plus";
import TriangleAlert from "lucide-react/icons/triangle-alert";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { t } from "@/i18n";
import type { DeliveryZone } from "@/shared/delivery";
import { formatPKR } from "@/shared/money";

// FR-S.1, FR-A6.3: delivery zones card on Settings → Delivery & Cities
// (Stitch: "Zain Wear — Admin Delivery Settings with Zones").
export function DeliveryZonesCard({ zones }: { zones: DeliveryZone[] }) {
  return (
    <Card data-testid="delivery-zones-card">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle>
            <h2>{t("settings.ui.zones.title")}</h2>
          </CardTitle>
          <CardDescription>{t("settings.ui.zones.description")}</CardDescription>
        </div>
        <Button asChild className="shrink-0">
          <Link href="/admin/settings/delivery/zones/new">
            <Plus aria-hidden />
            {t("settings.ui.zones.add")}
          </Link>
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {zones.length > 0 ? (
          <ul className="divide-y rounded-lg bg-surface px-3" aria-label={t("settings.ui.zones.title")}>
            {zones.map((zone) => {
              const cityLabel =
                zone.cityCount === 1
                  ? t("settings.ui.zones.cityOne")
                  : t("settings.ui.zones.cityMany", { count: zone.cityCount });
              return (
                <li
                  key={zone.id}
                  data-testid={`zone-row-${zone.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 px-2 py-3"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{zone.name}</span>
                    {zone.isDefault ? (
                      <Badge className="bg-brand-container text-brand-container-foreground">
                        {t("settings.ui.zones.defaultBadge")}
                      </Badge>
                    ) : null}
                    <span className="text-xs text-muted-foreground tabular-nums">· {cityLabel}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="text-sm font-semibold tabular-nums">{formatPKR(zone.fee)}</span>
                    <Link
                      href={`/admin/settings/delivery/zones/${zone.id}`}
                      aria-label={t("settings.ui.zones.editAria", { name: zone.name })}
                      className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-brand transition-colors hover:bg-surface-mid lg:min-h-8"
                    >
                      <span>{t("settings.ui.zones.edit")}</span>
                      <ChevronRight aria-hidden className="size-4" />
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p
            role="status"
            data-testid="zones-empty-notice"
            className="flex items-start gap-2.5 rounded-lg bg-warning-soft px-3.5 py-2.5 text-sm text-warning-soft-foreground"
          >
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>{t("settings.ui.zones.emptyNotice")}</span>
          </p>
        )}
      </CardContent>
    </Card>
  );
}

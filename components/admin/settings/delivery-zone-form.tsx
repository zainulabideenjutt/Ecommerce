"use client";

import Search from "lucide-react/icons/search";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import Store from "lucide-react/icons/store";
import Trash2 from "lucide-react/icons/trash-2";
import X from "lucide-react/icons/x";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { parseRupees, rupeesText } from "@/client/admin-api";
import { adminContentApi } from "@/client/admin-content";
import { useFormErrors } from "@/components/admin/catalog/use-form-errors";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { SwitchField } from "@/components/admin/fields";
import { FormField } from "@/components/admin/form-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { t } from "@/i18n";
import type { AdminCity } from "@/shared/content";
import { deliveryZoneSchema, MAX_DELIVERY_FEE, type DeliveryZone, type DeliveryZoneDetail } from "@/shared/delivery";
import { formatPKR } from "@/shared/money";

// FR-S.1, FR-A6.3: dedicated add/edit page for a delivery zone
// (Stitch: "Zain Wear — Admin Edit Delivery Zone").
export function DeliveryZoneForm({
  zone,
  zones,
  cities,
  chargeEnabled,
}: {
  zone?: DeliveryZoneDetail;
  zones: DeliveryZone[];
  cities: AdminCity[];
  chargeEnabled: boolean;
}) {
  const router = useRouter();
  const errors = useFormErrors();
  const isFirstZone = !zone && zones.length === 0;
  const otherZonesCount = zone ? zones.length - 1 : zones.length;

  const [name, setName] = useState(zone?.name ?? "");
  const [feeText, setFeeText] = useState(zone ? rupeesText(zone.fee) : "");
  const [isDefault, setIsDefault] = useState(zone ? zone.isDefault : isFirstZone);
  const [selectedIds, setSelectedIds] = useState<number[]>(zone?.cityIds ?? []);
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const zoneNameById = useMemo(() => new Map(zones.map((z) => [z.id, z.name])), [zones]);
  const cityById = useMemo(() => new Map(cities.map((c) => [c.id, c])), [cities]);

  const selectedCities = useMemo(
    () => selectedIds.map((id) => cityById.get(id)).filter((c): c is AdminCity => Boolean(c)),
    [selectedIds, cityById],
  );

  const filteredCities = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? cities.filter((c) => c.name.toLowerCase().includes(q) || c.province.toLowerCase().includes(q)) : cities;
  }, [cities, query]);

  const parsedFee = parseRupees(feeText);
  const previewFeePaisa = parsedFee !== null && !Number.isNaN(parsedFee) && parsedFee >= 0 ? parsedFee : 0;
  const previewFeeLabel = previewFeePaisa === 0 ? t("cart.summary.deliveryFree") : formatPKR(previewFeePaisa);
  const sampleCity =
    selectedCities[0]?.name ??
    (isDefault ? t("settings.ui.zones.previewOtherCities") : t("settings.ui.zones.previewSampleCity"));

  const defaultLocked = Boolean(zone?.isDefault) || isFirstZone;
  const canDelete = Boolean(
    zone && (!zone.isDefault || (otherZonesCount === 0 && !chargeEnabled)),
  );

  function toggleCity(cityId: number, checked: boolean) {
    setSelectedIds((prev) => {
      if (checked) return prev.includes(cityId) ? prev : [...prev, cityId];
      return prev.filter((id) => id !== cityId);
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    errors.reset();
    setLocalErrors({});

    const nextLocal: Record<string, string> = {};
    const fee = parseRupees(feeText);
    if (fee === null || Number.isNaN(fee) || fee < 0 || fee > MAX_DELIVERY_FEE) {
      nextLocal.fee = t("settings.ui.zones.feeInvalid");
    }

    const parsed = deliveryZoneSchema.safeParse({
      name,
      fee: fee ?? -1,
      isDefault: isDefault ? true : undefined,
      cityIds: selectedIds,
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "_");
        nextLocal[key] ??= issue.message;
      }
    }
    if (Object.keys(nextLocal).length > 0) {
      setLocalErrors(nextLocal);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        fee: fee!,
        ...(isDefault ? { isDefault: true } : {}),
        cityIds: selectedIds,
      };
      if (zone) {
        await adminContentApi.updateZone(zone.id, payload);
        toast.success(t("settings.ui.zones.saved"));
      } else {
        await adminContentApi.createZone(payload);
        toast.success(t("settings.ui.zones.added"));
      }
      router.push("/admin/settings/delivery");
      router.refresh();
    } catch (err) {
      errors.fromError(err);
    } finally {
      setSaving(false);
    }
  }

  const nameErrors = errors.errorsFor("name", localErrors.name ? [localErrors.name] : []);
  const feeErrors = errors.errorsFor("fee", localErrors.fee ? [localErrors.fee] : []);

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">
            {zone ? t("settings.ui.zones.editTitle") : t("settings.ui.zones.newTitle")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {zone ? zone.name : t("settings.ui.zones.newDescription")}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <Button type="button" variant="outline" asChild>
            <Link href="/admin/settings/delivery">{t("content.ui.cancel")}</Link>
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? <Spinner /> : null}
            {saving ? t("content.ui.saving") : t("settings.ui.zones.save")}
          </Button>
        </div>
      </div>

      {errors.formError ? (
        <p role="alert" className="rounded-lg bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">
          {errors.formError}
        </p>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-8">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>{t("settings.ui.zones.detailsCard")}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <FormField
                  id="zone-name"
                  label={t("settings.ui.zones.name")}
                  hint={t("settings.ui.zones.nameHint")}
                  errors={nameErrors}
                >
                  <Input
                    id="zone-name"
                    value={name}
                    maxLength={60}
                    placeholder={t("settings.ui.zones.namePlaceholder")}
                    aria-invalid={nameErrors.length > 0 || undefined}
                    onChange={(e) => setName(e.target.value)}
                  />
                </FormField>

                <FormField
                  id="zone-fee"
                  label={t("settings.ui.zones.fee")}
                  hint={t("settings.ui.zones.feeHint")}
                  errors={feeErrors}
                >
                  <InputGroup>
                    <InputGroupAddon>
                      <InputGroupText>Rs.</InputGroupText>
                    </InputGroupAddon>
                    <InputGroupInput
                      id="zone-fee"
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="0"
                      value={feeText}
                      aria-invalid={feeErrors.length > 0 || undefined}
                      onChange={(e) => setFeeText(e.target.value)}
                    />
                  </InputGroup>
                </FormField>

                <SwitchField
                  id="zone-default"
                  label={t("settings.ui.zones.isDefault")}
                  hint={
                    defaultLocked && zone?.isDefault
                      ? t("settings.ui.zones.isDefaultLockedHint")
                      : t("settings.ui.zones.isDefaultHint")
                  }
                  checked={isDefault}
                  disabled={defaultLocked}
                  onCheckedChange={setIsDefault}
                />
              </FieldGroup>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle>
                <h2>{t("settings.ui.zones.citiesCard")}</h2>
              </CardTitle>
              <span className="text-xs font-medium text-muted-foreground tabular-nums">
                {t("settings.ui.zones.selectedCount", { selected: selectedCities.length, total: cities.length })}
              </span>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <InputGroup>
                <InputGroupAddon>
                  <Search aria-hidden />
                </InputGroupAddon>
                <InputGroupInput
                  type="search"
                  aria-label={t("settings.ui.cities.search")}
                  placeholder={t("settings.ui.cities.search")}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </InputGroup>

              <div className="flex flex-wrap gap-2 border-b pb-4" data-testid="selected-city-chips">
                {selectedCities.length === 0 ? (
                  <span className="text-xs text-muted-foreground">
                    {isDefault ? t("settings.ui.zones.noCitiesDefaultHint") : t("settings.ui.zones.noCitiesSelected")}
                  </span>
                ) : (
                  selectedCities.map((city) => (
                    <span
                      key={city.id}
                      className="inline-flex items-center gap-1 rounded-full bg-surface-mid py-1 pr-1 pl-3 text-xs font-medium"
                    >
                      <span>{city.name}</span>
                      <button
                        type="button"
                        aria-label={t("settings.ui.zones.removeCityAria", { city: city.name })}
                        onClick={() => toggleCity(city.id, false)}
                        className="inline-flex min-h-11 min-w-11 -my-2 -mr-1 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground lg:my-0 lg:mr-0 lg:min-h-6 lg:min-w-6"
                      >
                        <X aria-hidden className="size-3.5" />
                      </button>
                    </span>
                  ))
                )}
              </div>

              {filteredCities.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">{t("settings.ui.cities.none")}</p>
              ) : (
                <div className="grid max-h-80 grid-cols-1 gap-x-4 gap-y-1 overflow-y-auto pr-1 sm:grid-cols-2">
                  {filteredCities.map((city) => {
                    const checked = selectedSet.has(city.id);
                    const otherZoneName =
                      city.zoneId && city.zoneId !== zone?.id ? (zoneNameById.get(city.zoneId) ?? null) : null;
                    const inputId = `zone-city-${city.id}`;
                    return (
                      <label
                        key={city.id}
                        htmlFor={inputId}
                        className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 transition-colors hover:bg-surface lg:min-h-9"
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Checkbox
                            id={inputId}
                            checked={checked}
                            onCheckedChange={(v) => toggleCity(city.id, v === true)}
                          />
                          <span className="truncate text-sm">{city.name}</span>
                        </span>
                        {otherZoneName && !checked ? (
                          <Badge variant="secondary" className="shrink-0 text-[11px] font-normal">
                            {t("settings.ui.zones.inOtherZone", { zone: otherZoneName })}
                          </Badge>
                        ) : null}
                      </label>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-6 lg:col-span-4">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>{t("settings.ui.zones.previewCard")}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="flex flex-col gap-3 text-sm">
                <li className="flex items-start gap-2.5">
                  <Store aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
                  <span className="tabular-nums">
                    {t("settings.ui.zones.previewPdp", { fee: previewFeeLabel, city: sampleCity })}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <ShoppingBag aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
                  <span className="tabular-nums">
                    {t("settings.ui.zones.previewCheckout", { fee: previewFeeLabel })}
                  </span>
                </li>
              </ul>
            </CardContent>
          </Card>

          {zone ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>{t("settings.ui.zones.deleteCard")}</h2>
                </CardTitle>
                <CardDescription>
                  {zone.isDefault && otherZonesCount > 0
                    ? t("settings.ui.zones.deleteDefaultBlocked")
                    : zone.isDefault && chargeEnabled
                      ? t("delivery.server.deleteLast")
                      : t("settings.ui.zones.deleteHint")}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {canDelete ? (
                  <ConfirmDialog
                    trigger={
                      <Button type="button" variant="outline" className="w-full text-destructive hover:text-destructive">
                        <Trash2 aria-hidden />
                        {t("settings.ui.zones.deleteButton")}
                      </Button>
                    }
                    title={t("settings.ui.zones.deleteTitle", { name: zone.name })}
                    description={t("settings.ui.zones.deleteBody")}
                    confirmLabel={t("settings.ui.zones.deleteConfirm")}
                    pendingLabel={t("content.ui.deleting")}
                    danger
                    onConfirm={async () => {
                      await adminContentApi.deleteZone(zone.id);
                      toast.success(t("settings.ui.zones.deleted", { name: zone.name }));
                      router.push("/admin/settings/delivery");
                      router.refresh();
                    }}
                  />
                ) : (
                  <Button type="button" variant="outline" disabled className="w-full">
                    <Trash2 aria-hidden />
                    {t("settings.ui.zones.deleteButton")}
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </form>
  );
}

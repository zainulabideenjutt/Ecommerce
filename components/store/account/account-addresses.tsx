"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import CircleAlert from "lucide-react/icons/circle-alert";
import MapPin from "lucide-react/icons/map-pin";
import Pencil from "lucide-react/icons/pencil";
import Plus from "lucide-react/icons/plus";
import Trash2 from "lucide-react/icons/trash-2";
import { toast } from "sonner";
import { StoreApiError } from "@/client/orders-api";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/i18n";
import { addressInputSchema, type AddressDTO } from "@/shared/account";
import { formatPkMobile } from "@/shared/phone";
import { accountApi, accountKeys } from "./account-api";
import { AccountShell } from "./account-shell";
import { toPkLocalDisplay } from "./auth-helpers";
import { CityPicker } from "./city-picker";
import { ConfirmDialog } from "./confirm-dialog";
import { PkPhoneInput } from "./pk-phone-input";

export function AddressCardView({
  address,
  actions,
}: {
  address: AddressDTO;
  actions?: React.ReactNode;
}) {
  return (
    <article className="flex flex-col justify-between gap-4 rounded-xl bg-card shadow-card p-5">
      <div className="flex flex-col gap-1.5">
        <div className="flex items-start justify-between gap-2">
          <h2 className="font-heading text-base font-semibold text-foreground">
            {address.label || address.fullName}
          </h2>
          {address.isDefault ? (
            <Badge variant="brand">{t("account.addresses.defaultBadge")}</Badge>
          ) : null}
        </div>
        <p className="text-sm font-medium text-foreground">{address.fullName}</p>
        <p className="text-sm text-muted-foreground tabular-nums">{formatPkMobile(address.phone)}</p>
        <p className="mt-1 text-sm text-muted-foreground whitespace-pre-line">
          {address.addressLine}
        </p>
        <p className="text-sm text-muted-foreground">
          {address.cityName}, {address.province}
        </p>
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">{actions}</div>
      ) : null}
    </article>
  );
}

type EditorMode =
  | { kind: "closed" }
  | { kind: "create" }
  | { kind: "edit"; address: AddressDTO };

export function AccountAddressesView() {
  const queryClient = useQueryClient();
  const [editorMode, setEditorMode] = React.useState<EditorMode>({ kind: "closed" });

  const [label, setLabel] = React.useState("");
  const [fullName, setFullName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [cityId, setCityId] = React.useState<number | null>(null);
  const [addressLine, setAddressLine] = React.useState("");
  const [isDefault, setIsDefault] = React.useState(false);

  const [formError, setFormError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const [settingDefaultId, setSettingDefaultId] = React.useState<number | null>(null);

  const profileQuery = useQuery({
    queryKey: accountKeys.profile,
    queryFn: ({ signal }) => accountApi.getProfile(signal),
  });

  const addressesQuery = useQuery({
    queryKey: accountKeys.addresses,
    queryFn: ({ signal }) => accountApi.listAddresses(signal),
  });

  const citiesQuery = useQuery({
    queryKey: accountKeys.cities,
    queryFn: ({ signal }) => accountApi.listCities(signal),
  });

  const addresses = addressesQuery.data?.addresses ?? [];
  const cities = citiesQuery.data?.cities ?? null;

  const openCreate = () => {
    setLabel("");
    setFullName("");
    setPhone("");
    setCityId(null);
    setAddressLine("");
    setIsDefault(addresses.length === 0);
    setFormError(null);
    setFieldErrors({});
    setEditorMode({ kind: "create" });
  };

  const openEdit = (addr: AddressDTO) => {
    setLabel(addr.label ?? "");
    setFullName(addr.fullName);
    setPhone(toPkLocalDisplay(addr.phone));
    setCityId(addr.cityId);
    setAddressLine(addr.addressLine);
    setIsDefault(addr.isDefault);
    setFormError(null);
    setFieldErrors({});
    setEditorMode({ kind: "edit", address: addr });
  };

  const closeEditor = () => {
    setEditorMode({ kind: "closed" });
    setFormError(null);
    setFieldErrors({});
  };

  const invalidateAddresses = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: accountKeys.addresses }),
      queryClient.invalidateQueries({ queryKey: accountKeys.profile }),
    ]);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const parsed = addressInputSchema.safeParse({
      label: label.trim() || null,
      fullName: fullName.trim(),
      phone: phone.trim(),
      cityId: cityId ?? 0,
      addressLine: addressLine.trim(),
      isDefault,
    });

    if (!parsed.success) {
      const nextFields: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "_");
        nextFields[key] ??= issue.message;
      }
      setFieldErrors(nextFields);
      return;
    }

    setSaving(true);
    try {
      if (editorMode.kind === "edit") {
        await accountApi.updateAddress(editorMode.address.id, parsed.data);
      } else {
        await accountApi.createAddress(parsed.data);
      }
      await invalidateAddresses();
      toast.success(t("account.addresses.saved"));
      closeEditor();
    } catch (error) {
      if (error instanceof StoreApiError) {
        setFormError(error.message);
        if (Object.keys(error.fields).length > 0) {
          setFieldErrors(error.fields);
        }
      } else {
        setFormError(t("orders.ui.error.generic"));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSetDefault = async (id: number) => {
    setSettingDefaultId(id);
    try {
      await accountApi.updateAddress(id, { isDefault: true });
      await invalidateAddresses();
      toast.success(t("account.addresses.saved"));
    } catch (error) {
      toast.error(error instanceof StoreApiError ? error.message : t("orders.ui.error.generic"));
    } finally {
      setSettingDefaultId(null);
    }
  };

  const handleDelete = async (id: number) => {
    await accountApi.deleteAddress(id);
    await invalidateAddresses();
    if (editorMode.kind === "edit" && editorMode.address.id === id) {
      closeEditor();
    }
    toast.success(t("account.addresses.deleted"));
  };

  return (
    <AccountShell active="addresses" ordersCount={profileQuery.data?.stats.totalOrders}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">
            {t("account.addresses.title")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("account.addresses.subtitle")}</p>
        </div>

        {editorMode.kind === "closed" ? (
          <Button type="button" onClick={openCreate}>
            <Plus aria-hidden />
            {t("account.addresses.add")}
          </Button>
        ) : null}
      </header>

      {/* Inline Add/Edit Form Panel (no form modal or side-drawer per docs/FRONTEND.md) */}
      {editorMode.kind !== "closed" ? (
        <Card>
          <CardHeader>
            <CardTitle>
              {editorMode.kind === "edit"
                ? t("account.addresses.edit")
                : t("account.addresses.add")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSave} noValidate className="flex flex-col gap-5">
              {formError ? (
                <Alert variant="destructive">
                  <CircleAlert aria-hidden />
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              ) : null}

              <FieldGroup className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <Field data-invalid={Boolean(fieldErrors.label) || undefined}>
                  <FieldLabel htmlFor="addr-label">{t("account.addresses.field.label")}</FieldLabel>
                  <Input
                    id="addr-label"
                    name="label"
                    type="text"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    disabled={saving}
                    placeholder="Home"
                    aria-invalid={Boolean(fieldErrors.label) || undefined}
                  />
                  {fieldErrors.label ? <FieldError>{fieldErrors.label}</FieldError> : null}
                </Field>

                <Field data-invalid={Boolean(fieldErrors.fullName) || undefined}>
                  <FieldLabel htmlFor="addr-fullname">
                    {t("account.addresses.field.recipientName")}
                  </FieldLabel>
                  <Input
                    id="addr-fullname"
                    name="fullName"
                    type="text"
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    disabled={saving}
                    aria-invalid={Boolean(fieldErrors.fullName) || undefined}
                  />
                  {fieldErrors.fullName ? <FieldError>{fieldErrors.fullName}</FieldError> : null}
                </Field>

                <Field data-invalid={Boolean(fieldErrors.phone) || undefined}>
                  <FieldLabel htmlFor="addr-phone">{t("account.addresses.field.phone")}</FieldLabel>
                  <PkPhoneInput
                    id="addr-phone"
                    name="phone"
                    value={phone}
                    onChange={setPhone}
                    disabled={saving}
                    invalid={Boolean(fieldErrors.phone)}
                    describedBy={fieldErrors.phone ? "addr-phone-err" : undefined}
                  />
                  {fieldErrors.phone ? (
                    <FieldError id="addr-phone-err">{fieldErrors.phone}</FieldError>
                  ) : null}
                </Field>

                <Field data-invalid={Boolean(fieldErrors.cityId) || undefined}>
                  <FieldLabel htmlFor="addr-city">{t("account.addresses.field.city")}</FieldLabel>
                  <CityPicker
                    id="addr-city"
                    cities={cities}
                    failed={citiesQuery.isError}
                    value={cityId}
                    invalid={Boolean(fieldErrors.cityId)}
                    disabled={saving}
                    onChange={setCityId}
                  />
                  {fieldErrors.cityId ? <FieldError>{fieldErrors.cityId}</FieldError> : null}
                </Field>

                <Field
                  className="md:col-span-2"
                  data-invalid={Boolean(fieldErrors.addressLine) || undefined}
                >
                  <FieldLabel htmlFor="addr-line">
                    {t("account.addresses.field.address")}
                  </FieldLabel>
                  <Textarea
                    id="addr-line"
                    name="addressLine"
                    rows={3}
                    value={addressLine}
                    onChange={(e) => setAddressLine(e.target.value)}
                    disabled={saving}
                    placeholder={t("checkout.field.addressPlaceholder")}
                    aria-invalid={Boolean(fieldErrors.addressLine) || undefined}
                  />
                  {fieldErrors.addressLine ? <FieldError>{fieldErrors.addressLine}</FieldError> : null}
                </Field>
              </FieldGroup>

              <div className="flex min-h-11 items-center gap-2.5 lg:min-h-0">
                <Checkbox
                  id="addr-default"
                  checked={isDefault}
                  onCheckedChange={(checked) => setIsDefault(Boolean(checked))}
                  disabled={saving}
                />
                <Label htmlFor="addr-default" className="cursor-pointer">
                  {t("account.addresses.field.isDefault")}
                </Label>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" disabled={saving}>
                  {saving ? <Spinner /> : null}
                  {t("account.addresses.save")}
                </Button>
                <Button type="button" variant="outline" disabled={saving} onClick={closeEditor}>
                  {t("content.ui.cancel")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {addressesQuery.isLoading ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2" aria-hidden>
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-44 w-full rounded-xl" />
          ))}
        </div>
      ) : addressesQuery.isError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-destructive-soft p-5 text-destructive-soft-foreground"
        >
          <p className="text-sm font-medium">{t("orders.ui.error.generic")}</p>
          <Button type="button" variant="outline" onClick={() => void addressesQuery.refetch()}>
            {t("cart.error.retry")}
          </Button>
        </div>
      ) : addresses.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl bg-surface px-6 py-12 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <MapPin aria-hidden className="size-6" />
          </span>
          <h2 className="font-heading text-lg font-semibold">{t("account.addresses.emptyTitle")}</h2>
          <p className="max-w-md text-sm text-muted-foreground">{t("account.addresses.emptyBody")}</p>
          {editorMode.kind === "closed" ? (
            <Button type="button" onClick={openCreate} className="mt-1">
              <Plus aria-hidden />
              {t("account.addresses.add")}
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {addresses.map((addr) => (
            <AddressCardView
              key={addr.id}
              address={addr}
              actions={
                <>
                  {!addr.isDefault ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="default"
                      disabled={settingDefaultId === addr.id}
                      onClick={() => void handleSetDefault(addr.id)}
                    >
                      {settingDefaultId === addr.id ? <Spinner /> : null}
                      {t("account.addresses.setDefault")}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="outline"
                    size="default"
                    onClick={() => openEdit(addr)}
                  >
                    <Pencil aria-hidden />
                    {t("account.addresses.edit")}
                  </Button>
                  <ConfirmDialog
                    trigger={
                      <Button
                        type="button"
                        variant="ghost"
                        size="default"
                        className="text-destructive hover:bg-destructive-soft hover:text-destructive"
                      >
                        <Trash2 aria-hidden />
                        {t("account.addresses.delete")}
                      </Button>
                    }
                    title={t("account.addresses.deleteTitle")}
                    description={t("account.addresses.deleteBody")}
                    confirmLabel={t("account.addresses.delete")}
                    pendingLabel={t("adminOrders.ui.blacklistPage.removing")}
                    cancelLabel={t("content.ui.cancel")}
                    danger
                    onConfirm={() => handleDelete(addr.id)}
                  />
                </>
              }
            />
          ))}
        </div>
      )}
    </AccountShell>
  );
}

"use client";

import { useForm } from "@tanstack/react-form";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { adminContentApi } from "@/client/admin-content";
import { SaveBar } from "@/components/admin/content/save-bar";
import { FormField } from "@/components/admin/form-field";
import { SingleImagePicker } from "@/components/admin/catalog/image-picker";
import { schemaValidator, useFormErrors } from "@/components/admin/catalog/use-form-errors";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldGroup, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/i18n";
import { CURRENCY_FORMATS, storeSettingsPatchSchema, type CurrencyFormat, type StoreSettings } from "@/shared/content";
import { formatWhatsAppProductMessage } from "@/shared/whatsapp";

type Values = {
  name: string;
  tagline: string;
  phone: string;
  whatsapp: string;
  whatsappGreeting: string;
  whatsappProductMessage: string;
  email: string;
  address: string;
  facebook: string;
  instagram: string;
  tiktok: string;
  youtube: string;
  currencyFormat: CurrencyFormat;
  ga4Id: string;
  metaPixelId: string;
  metaCapiToken: string;
  clearMetaCapiToken: boolean;
  metaCapiTestCode: string;
  allowBackorders: boolean;
  backorderThreshold: string;
};

const blank = (v: string) => (v.trim() === "" ? null : v.trim());

const CURRENCY_HINTS = {
  "Rs.": "settings.ui.store.currency.dot",
  Rs: "settings.ui.store.currency.noDot",
  PKR: "settings.ui.store.currency.code",
  "₨": "settings.ui.store.currency.sign",
} as const satisfies Record<CurrencyFormat, string>;

function toPatch(v: Values) {
  return {
    name: v.name,
    tagline: v.tagline,
    phone: blank(v.phone),
    whatsapp: blank(v.whatsapp),
    whatsappGreeting: v.whatsappGreeting.trim(),
    whatsappProductMessage: v.whatsappProductMessage.trim(),
    email: blank(v.email),
    address: blank(v.address),
    facebook: blank(v.facebook),
    instagram: blank(v.instagram),
    tiktok: blank(v.tiktok),
    youtube: blank(v.youtube),
    currencyFormat: v.currencyFormat,
    ga4Id: blank(v.ga4Id),
    metaPixelId: blank(v.metaPixelId),
    ...(v.metaCapiToken.trim() !== ""
      ? { metaCapiToken: v.metaCapiToken.trim() }
      : v.clearMetaCapiToken
        ? { metaCapiToken: null }
        : {}),
    metaCapiTestCode: blank(v.metaCapiTestCode),
    allowBackorders: v.allowBackorders,
    backorderThreshold: Number.isFinite(Number.parseInt(v.backorderThreshold, 10))
      ? Math.max(0, Math.min(10000, Number.parseInt(v.backorderThreshold, 10)))
      : 10,
  };
}
const patchValidator = schemaValidator({ safeParse: (v: unknown) => storeSettingsPatchSchema.safeParse(toPatch(v as Values)) });

const socials = [
  { name: "facebook", labelKey: "settings.ui.store.facebook", placeholder: "https://facebook.com/…" },
  { name: "instagram", labelKey: "settings.ui.store.instagram", placeholder: "https://instagram.com/…" },
  { name: "tiktok", labelKey: "settings.ui.store.tiktok", placeholder: "https://tiktok.com/@…" },
  { name: "youtube", labelKey: "settings.ui.store.youtube", placeholder: "https://youtube.com/@…" },
] as const;

// FR-A6.1, FR-A6.2: store name, logo, contacts, social links and currency format.
export function StoreSettingsForm({ settings }: { settings: StoreSettings }) {
  const router = useRouter();
  const errors = useFormErrors();
  const [logoUrl, setLogoUrl] = useState(settings.logoUrl);
  const [capiTokenMasked, setCapiTokenMasked] = useState(settings.metaCapiTokenMasked);

  const form = useForm({
    defaultValues: {
      name: settings.name,
      tagline: settings.tagline,
      phone: settings.phone ?? "",
      whatsapp: settings.whatsapp ?? "",
      whatsappGreeting: settings.whatsappGreeting,
      whatsappProductMessage: settings.whatsappProductMessage,
      email: settings.email ?? "",
      address: settings.address ?? "",
      facebook: settings.facebook ?? "",
      instagram: settings.instagram ?? "",
      tiktok: settings.tiktok ?? "",
      youtube: settings.youtube ?? "",
      currencyFormat: settings.currencyFormat,
      ga4Id: settings.ga4Id ?? "",
      metaPixelId: settings.metaPixelId ?? "",
      metaCapiToken: "",
      clearMetaCapiToken: false,
      metaCapiTestCode: settings.metaCapiTestCode ?? "",
      allowBackorders: settings.allowBackorders,
      backorderThreshold: String(settings.backorderThreshold),
    } satisfies Values as Values,
    validators: { onSubmit: patchValidator },
    onSubmit: async ({ value }) => {
      errors.reset();
      try {
        const updated = await adminContentApi.updateStoreSettings(toPatch(value));
        setCapiTokenMasked(updated.metaCapiTokenMasked);
        form.setFieldValue("metaCapiToken", "");
        form.setFieldValue("clearMetaCapiToken", false);
        toast.success(t("settings.ui.saved"));
        router.refresh();
      } catch (e) {
        errors.fromError(e);
      }
    },
  });

  // The logo is processed in the background; poll until the new image is ready.
  async function waitForLogo(previous: string | null) {
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const next = await adminContentApi.storeSettings();
      if (next.logoUrl && next.logoUrl !== previous) {
        setLogoUrl(next.logoUrl);
        router.refresh();
        return;
      }
    }
  }

  const text = (name: Exclude<keyof Values, "currencyFormat" | "allowBackorders" | "backorderThreshold" | "whatsappProductMessage" | "clearMetaCapiToken">, id: string, label: string, opts: { hint?: string; type?: string; inputMode?: "tel" | "email" | "url" | "numeric"; placeholder?: string; autoComplete?: string; maxLength?: number } = {}) => (
    <form.Field name={name}>
      {(field) => (
        <FormField id={id} label={label} hint={opts.hint} errors={errors.errorsFor(name, field.state.meta.errors)}>
          <Input
            id={id}
            type={opts.type ?? "text"}
            inputMode={opts.inputMode}
            autoComplete={opts.autoComplete ?? "off"}
            placeholder={opts.placeholder}
            maxLength={opts.maxLength}
            value={field.state.value}
            onBlur={field.handleBlur}
            onChange={(e) => field.handleChange(e.target.value)}
          />
        </FormField>
      )}
    </form.Field>
  );

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit();
      }}
      className="flex flex-col gap-6"
    >
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("settings.ui.store.brandCard")}</h2>
          </CardTitle>
          <CardDescription>{t("settings.ui.store.brandHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              {text("name", "store-name", t("settings.ui.store.name"))}
              {text("tagline", "store-tagline", t("settings.ui.store.tagline"))}
            </div>
            <SingleImagePicker
              label={t("settings.ui.store.logo")}
              emptyLabel={t("settings.ui.store.noLogo")}
              src={logoUrl}
              onUpload={async (file) => {
                const previous = logoUrl;
                await adminContentApi.uploadLogo(file);
                toast(t("settings.ui.store.logoUploaded"), { description: t("settings.ui.store.logoProcessing") });
                void waitForLogo(previous);
              }}
              onRemove={async () => {
                await adminContentApi.removeLogo();
                setLogoUrl(null);
                toast.success(t("settings.ui.store.logoRemoved"));
                router.refresh();
              }}
            />
            <p className="-mt-2 text-sm text-muted-foreground">{t("settings.ui.store.logoHint")}</p>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("settings.ui.store.contactCard")}</h2>
          </CardTitle>
          <CardDescription>{t("settings.ui.store.contactHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              {text("phone", "store-phone", t("settings.ui.store.phone"), { type: "tel", inputMode: "tel", placeholder: "042 1234567" })}
              {text("whatsapp", "store-whatsapp", t("settings.ui.store.whatsapp"), { type: "tel", inputMode: "tel", placeholder: "0300 1234567", hint: t("settings.ui.store.whatsappHint") })}
            </div>
            {text("email", "store-email", t("settings.ui.store.email"), { type: "email", inputMode: "email", placeholder: "hello@example.pk" })}
            <form.Field name="address">
              {(field) => (
                <FormField id="store-address" label={t("settings.ui.store.address")} errors={errors.errorsFor("address", field.state.meta.errors)}>
                  <Textarea id="store-address" rows={3} maxLength={300} value={field.state.value} onChange={(e) => field.handleChange(e.target.value)} />
                </FormField>
              )}
            </form.Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("settings.ui.store.whatsappMessagesCard")}</h2>
          </CardTitle>
          <CardDescription>{t("settings.ui.store.whatsappMessagesHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            {text("whatsappGreeting", "store-whatsapp-greeting", t("settings.ui.store.whatsappGreeting"), {
              maxLength: 300,
              placeholder: t("settings.ui.store.whatsappGreetingPlaceholder"),
              hint: t("settings.ui.store.whatsappGreetingHint"),
            })}
            <form.Field name="whatsappProductMessage">
              {(field) => (
                <FormField
                  id="store-whatsapp-product-message"
                  label={t("settings.ui.store.whatsappProductMessage")}
                  hint={t("settings.ui.store.whatsappProductMessageHint")}
                  errors={errors.errorsFor("whatsappProductMessage", field.state.meta.errors)}
                >
                  <Textarea
                    id="store-whatsapp-product-message"
                    rows={3}
                    maxLength={500}
                    placeholder={t("settings.ui.store.whatsappProductMessagePlaceholder")}
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                  />
                </FormField>
              )}
            </form.Field>
            <form.Subscribe selector={(s) => s.values.whatsappProductMessage}>
              {(template) => {
                const preview = formatWhatsAppProductMessage(template, {
                  name: "LED Acrylic Drawing Board",
                  qty: 1,
                  price: "Rs. 1,399",
                  url: "https://store.pk/led-board",
                });
                return (
                  <div className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">{t("settings.ui.store.whatsappPreviewLabel")}</span>{" "}
                    {preview || t("settings.ui.store.whatsappPreviewEmpty")}
                  </div>
                );
              }}
            </form.Subscribe>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("settings.ui.store.socialCard")}</h2>
          </CardTitle>
          <CardDescription>{t("settings.ui.store.socialHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2">
            {socials.map((s) => (
              <div key={s.name}>{text(s.name, `store-${s.name}`, t(s.labelKey), { type: "url", inputMode: "url", placeholder: s.placeholder })}</div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("settings.ui.store.currencyCard")}</h2>
          </CardTitle>
          <CardDescription>{t("settings.ui.store.currencyHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form.Field name="currencyFormat">
            {(field) => (
              <FieldSet>
                <FieldLegend className="sr-only">{t("settings.ui.store.currency")}</FieldLegend>
                <RadioGroup
                  value={field.state.value}
                  onValueChange={(v) => field.handleChange(v as CurrencyFormat)}
                  aria-label={t("settings.ui.store.currency")}
                  className="grid-cols-1 gap-3 sm:grid-cols-2"
                >
                  {CURRENCY_FORMATS.map((f) => {
                    const id = `store-currency-${CURRENCY_FORMATS.indexOf(f)}`;
                    return (
                      <label
                        key={f}
                        htmlFor={id}
                        className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border p-3 has-data-checked:border-primary has-data-checked:bg-primary/5"
                      >
                        <RadioGroupItem id={id} value={f} aria-label={`${f} 1,499`} aria-describedby={`${id}-hint`} />
                        <span className="flex flex-col">
                          <span className="font-medium tabular-nums">{f} 1,499</span>
                          {/* "Rs.", "Rs" and "₨" look almost alike, so each one says what it is. */}
                          <span id={`${id}-hint`} className="text-xs text-muted-foreground">
                            {t(CURRENCY_HINTS[f])}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </RadioGroup>
              </FieldSet>
            )}
          </form.Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("settings.ui.store.inventoryCard")}</h2>
          </CardTitle>
          <CardDescription>{t("settings.ui.store.inventoryHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <form.Field name="allowBackorders">
              {(field) => (
                <div className="flex min-h-11 items-start justify-between gap-4 rounded-lg border p-3.5">
                  <div className="flex flex-col gap-1">
                    <label htmlFor="store-allow-backorders" className="cursor-pointer text-sm font-medium">
                      {t("settings.ui.store.allowBackorders")}
                    </label>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {t("settings.ui.store.allowBackordersHint")}
                    </p>
                  </div>
                  <Switch
                    id="store-allow-backorders"
                    checked={field.state.value}
                    onCheckedChange={(v) => field.handleChange(v)}
                  />
                </div>
              )}
            </form.Field>
            <form.Subscribe selector={(s) => s.values.allowBackorders}>
              {(allowBackorders) => (
                <form.Field name="backorderThreshold">
                  {(field) => (
                    <FormField
                      id="store-backorder-threshold"
                      label={t("settings.ui.store.backorderThreshold")}
                      hint={t("settings.ui.store.backorderThresholdHint")}
                      errors={errors.errorsFor("backorderThreshold", field.state.meta.errors)}
                    >
                      <Input
                        id="store-backorder-threshold"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={10000}
                        disabled={!allowBackorders}
                        className="max-w-44"
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                      />
                    </FormField>
                  )}
                </form.Field>
              )}
            </form.Subscribe>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("settings.ui.store.analyticsCard")}</h2>
          </CardTitle>
          <CardDescription>{t("settings.ui.store.analyticsHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2">
            {text("ga4Id", "store-ga4", t("settings.ui.store.ga4Id"), { placeholder: "G-XXXXXXXXXX", hint: t("settings.ui.store.ga4IdHint") })}
            {text("metaPixelId", "store-pixel", t("settings.ui.store.metaPixelId"), { inputMode: "numeric", placeholder: "123456789012345", hint: t("settings.ui.store.metaPixelIdHint") })}
            <form.Subscribe selector={(s) => s.values.clearMetaCapiToken}>
              {(clearing) => (
                <form.Field name="metaCapiToken">
                  {(field) => (
                    <FormField
                      id="store-meta-capi-token"
                      label={t("settings.ui.store.metaCapiToken")}
                      hint={
                        clearing
                          ? t("settings.ui.store.metaCapiTokenCleared")
                          : capiTokenMasked
                            ? t("settings.ui.store.metaCapiTokenSaved", { masked: capiTokenMasked })
                            : t("settings.ui.store.metaCapiTokenHint")
                      }
                      errors={errors.errorsFor("metaCapiToken", field.state.meta.errors)}
                    >
                      <div className="flex flex-col gap-2">
                        <Input
                          id="store-meta-capi-token"
                          type="password"
                          autoComplete="new-password"
                          placeholder={capiTokenMasked ?? "EAA…"}
                          value={field.state.value}
                          onBlur={field.handleBlur}
                          onChange={(e) => {
                            field.handleChange(e.target.value);
                            if (e.target.value.trim() !== "" && clearing) {
                              form.setFieldValue("clearMetaCapiToken", false);
                            }
                          }}
                        />
                        {capiTokenMasked && !clearing ? (
                          <div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-auto px-0 text-xs text-muted-foreground hover:text-destructive"
                              onClick={() => {
                                form.setFieldValue("metaCapiToken", "");
                                form.setFieldValue("clearMetaCapiToken", true);
                              }}
                            >
                              {t("settings.ui.store.metaCapiTokenClear")}
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    </FormField>
                  )}
                </form.Field>
              )}
            </form.Subscribe>
            {text("metaCapiTestCode", "store-meta-capi-test-code", t("settings.ui.store.metaCapiTestCode"), {
              placeholder: "TEST12345",
              hint: t("settings.ui.store.metaCapiTestCodeHint"),
            })}
          </div>
        </CardContent>
      </Card>

      <SaveBar
        formError={errors.formError}
        idleText={t("content.ui.unsavedHint")}
        submit={
          <form.Subscribe selector={(s) => s.isSubmitting}>
            {(isSubmitting) => (
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? <Spinner /> : null}
                {isSubmitting ? t("content.ui.saving") : t("settings.ui.save")}
              </Button>
            )}
          </form.Subscribe>
        }
      />
    </form>
  );
}

"use client";

import Minus from "lucide-react/icons/minus";
import Plus from "lucide-react/icons/plus";
import Search from "lucide-react/icons/search";
import Trash2 from "lucide-react/icons/trash-2";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ApiError, parseRupees, rupeesText } from "@/client/admin-api";
import { adminOrdersApi } from "@/client/admin-orders";
import { OptionSelect } from "@/components/admin/fields";
import { FormField } from "@/components/admin/form-field";
import { ItemThumb } from "@/components/store/orders/order-parts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/i18n";
import type { AdminOrderDetail, AdminVariantOption } from "@/shared/admin-orders";
import { CART_MAX_ITEM_QUANTITY, CART_MAX_LINES } from "@/shared/cart";
import { formatPKR } from "@/shared/money";
import { displayPhone } from "@/shared/phone";
import type { StorefrontProductImage } from "@/shared/storefront";

interface Line {
  variantId: number;
  productName: string;
  variantLabel: string;
  sku: string;
  image: StorefrontProductImage | null;
  /** Shown only as a guide; the server keeps the charged price for existing lines. */
  unitPrice: number;
  quantity: number;
  /** Stock left on the shelf (not counting this order). */
  stock: number | null;
  isNew: boolean;
}

type Fields = Record<string, string[]>;

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

const clampQty = (n: number) => Math.min(CART_MAX_ITEM_QUANTITY, Math.max(1, Math.floor(n) || 1));

// FR-A3.4: edit items, address and notes before shipping. Totals, GST, delivery and stock are
// recomputed on the server in one transaction; this page only collects the new values.
export function OrderEditor({ order, cities }: { order: AdminOrderDetail; cities: Array<{ id: number; name: string }> }) {
  const router = useRouter();
  const [lines, setLines] = useState<Line[]>(() =>
    order.items
      .filter((i) => i.variantId !== null)
      .map((i) => ({
        variantId: i.variantId!,
        productName: i.productName,
        variantLabel: i.variantLabel,
        sku: i.sku,
        image: i.image,
        unitPrice: i.unitPrice,
        quantity: i.quantity,
        stock: i.currentStock,
        isNew: false,
      })),
  );
  const [customerName, setCustomerName] = useState(order.customerName);
  const [phone, setPhone] = useState(displayPhone(order.phone));
  const [email, setEmail] = useState(order.email ?? "");
  const [cityId, setCityId] = useState(order.cityId ? String(order.cityId) : "");
  const [addressLine, setAddressLine] = useState(order.addressLine);
  const [deliveryFeeInput, setDeliveryFeeInput] = useState(rupeesText(order.deliveryFee));
  const [notes, setNotes] = useState(order.notes ?? "");
  const [fields, setFields] = useState<Fields>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [search, setSearch] = useState("");
  const term = useDebounced(search.trim(), 300);
  const [results, setResults] = useState<AdminVariantOption[]>([]);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    if (term.length < 2) {
      setResults([]);
      return;
    }
    let live = true;
    setSearching(true);
    adminOrdersApi
      .searchVariants(term)
      .then((r) => live && setResults(r.variants))
      .catch(() => live && setResults([]))
      .finally(() => live && setSearching(false));
    return () => {
      live = false;
    };
  }, [term]);

  const cityOptions = [...cities];
  if (order.cityId && !cities.some((c) => c.id === order.cityId)) cityOptions.unshift({ id: order.cityId, name: order.cityName });
  const estimate = lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);
  const err = (name: string) => fields[name] ?? [];

  function setQty(variantId: number, quantity: number) {
    setLines((ls) => ls.map((l) => (l.variantId === variantId ? { ...l, quantity: clampQty(quantity) } : l)));
  }

  function addVariant(v: AdminVariantOption) {
    setLines((ls) => {
      const existing = ls.find((l) => l.variantId === v.variantId);
      if (existing) return ls.map((l) => (l.variantId === v.variantId ? { ...l, quantity: clampQty(l.quantity + 1) } : l));
      if (ls.length >= CART_MAX_LINES) return ls;
      return [
        ...ls,
        { variantId: v.variantId, productName: v.productName, variantLabel: v.variantLabel, sku: v.sku, image: v.image, unitPrice: v.price, quantity: 1, stock: v.stock, isNew: true },
      ];
    });
    setSearch("");
    setResults([]);
  }

  async function save() {
    setFields({});
    setFormError(null);
    if (lines.length === 0) return setFormError(t("adminOrders.ui.edit.needItem"));
    const parsedDeliveryFee = deliveryFeeInput.trim() === "" ? 0 : parseRupees(deliveryFeeInput);
    if (parsedDeliveryFee === null || Number.isNaN(parsedDeliveryFee)) {
      setFields({ deliveryFee: [t("settings.ui.delivery.standardFeeInvalid")] });
      setFormError(t("adminOrders.ui.edit.checkFields"));
      return;
    }
    setSaving(true);
    try {
      await adminOrdersApi.edit(order.id, {
        items: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })),
        customerName: customerName.trim(),
        phone: phone.trim(),
        email: email.trim(),
        ...(cityId ? { cityId: Number(cityId) } : {}),
        addressLine: addressLine.trim(),
        ...(parsedDeliveryFee !== order.deliveryFee ? { deliveryFee: parsedDeliveryFee } : {}),
        notes: notes.trim() || null,
      });
      toast.success(t("adminOrders.ui.edit.saved", { number: order.orderNumber }));
      router.push(`/admin/orders/${order.id}`);
      router.refresh();
    } catch (e) {
      if (e instanceof ApiError) {
        setFields(e.fields);
        const itemErrors = Object.entries(e.fields).filter(([k]) => k.startsWith("items"));
        setFormError(itemErrors.length ? (itemErrors[0]![1][0] ?? e.message) : Object.keys(e.fields).length ? t("adminOrders.ui.edit.checkFields") : e.message);
      } else {
        setFormError(t("adminOrders.ui.actionFailed"));
      }
      setSaving(false);
    }
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="flex flex-col gap-6"
    >
      {formError ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("adminOrders.ui.edit.items")}</h2>
          </CardTitle>
          <CardDescription>{t("adminOrders.ui.edit.itemsHint")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <ul className="flex flex-col divide-y">
            {lines.map((l) => {
              const over = l.isNew && l.stock !== null && l.quantity > l.stock;
              return (
                <li key={l.variantId} data-testid={`edit-line-${l.sku}`} className="flex flex-wrap items-center gap-3 py-3 first:pt-0">
                  <ItemThumb image={l.image} className="w-12" />
                  <div className="min-w-0 flex-1 basis-40">
                    <p className="text-sm font-medium">{l.productName}</p>
                    <p className="text-xs text-muted-foreground">
                      {l.variantLabel} · {t("adminOrders.ui.sku", { sku: l.sku })}
                    </p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {formatPKR(l.unitPrice)}
                      {l.isNew ? ` · ${t("adminOrders.ui.edit.newLine")}` : ""}
                      {l.stock !== null ? ` · ${t("adminOrders.ui.edit.inStock", { count: l.stock })}` : ""}
                    </p>
                    {over ? <p className="text-xs text-destructive">{t("adminOrders.ui.edit.overStock", { count: l.stock ?? 0 })}</p> : null}
                  </div>
                  <div className="flex items-center gap-1">
                    <Button type="button" variant="outline" size="icon-sm" aria-label={t("adminOrders.ui.edit.decrease")} disabled={l.quantity <= 1} onClick={() => setQty(l.variantId, l.quantity - 1)}>
                      <Minus />
                    </Button>
                    <label htmlFor={`qty-${l.variantId}`} className="sr-only">
                      {t("adminOrders.ui.edit.quantity")}
                    </label>
                    <Input
                      id={`qty-${l.variantId}`}
                      inputMode="numeric"
                      className="w-14 text-center tabular-nums"
                      value={l.quantity}
                      onChange={(e) => setQty(l.variantId, Number(e.target.value.replace(/\D/g, "")))}
                    />
                    <Button type="button" variant="outline" size="icon-sm" aria-label={t("adminOrders.ui.edit.increase")} onClick={() => setQty(l.variantId, l.quantity + 1)}>
                      <Plus />
                    </Button>
                  </div>
                  <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => setLines((ls) => ls.filter((x) => x.variantId !== l.variantId))}>
                    <Trash2 aria-hidden />
                    {t("adminOrders.ui.edit.remove")}
                  </Button>
                </li>
              );
            })}
          </ul>
          {lines.length === 0 ? <p className="text-sm text-muted-foreground">{t("adminOrders.ui.edit.needItem")}</p> : null}
          <p className="text-sm text-muted-foreground">
            {t("adminOrders.ui.edit.estimate", { amount: formatPKR(estimate) })}
          </p>

          <div className="flex flex-col gap-2">
            <label htmlFor="edit-add" className="text-sm font-medium">
              {t("adminOrders.ui.edit.add")}
            </label>
            <InputGroup>
              <InputGroupAddon>{searching ? <Spinner /> : <Search />}</InputGroupAddon>
              <InputGroupInput
                id="edit-add"
                type="search"
                autoComplete="off"
                placeholder={t("adminOrders.ui.edit.addPlaceholder")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.preventDefault();
                }}
              />
            </InputGroup>
            {term.length >= 2 && !searching && results.length === 0 ? <p className="text-sm text-muted-foreground">{t("adminOrders.ui.edit.noResults")}</p> : null}
            {results.length ? (
              <ul className="flex max-h-72 flex-col divide-y overflow-y-auto rounded-lg bg-surface px-3" aria-label={t("adminOrders.ui.edit.results")}>
                {results.map((v) => (
                  <li key={v.variantId}>
                    <button
                      type="button"
                      data-testid={`variant-option-${v.sku}`}
                      disabled={v.stock <= 0}
                      onClick={() => addVariant(v)}
                      className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted disabled:opacity-50"
                    >
                      <ItemThumb image={v.image} className="w-9" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{v.productName}</span>
                        <span className="block text-xs text-muted-foreground">
                          {v.variantLabel} · {v.sku}
                        </span>
                      </span>
                      <span className="text-right text-xs tabular-nums">
                        <span className="block text-sm">{formatPKR(v.price)}</span>
                        <span className={v.stock <= 0 ? "text-destructive" : "text-muted-foreground"}>
                          {v.stock <= 0 ? t("adminOrders.ui.edit.outOfStock") : t("adminOrders.ui.edit.inStock", { count: v.stock })}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("adminOrders.ui.edit.customer")}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="eo-name" label={t("adminOrders.ui.edit.name")} errors={err("customerName")}>
                <Input id="eo-name" autoComplete="off" value={customerName} onChange={(e) => setCustomerName(e.target.value)} aria-invalid={err("customerName").length > 0 || undefined} />
              </FormField>
              <FormField id="eo-phone" label={t("adminOrders.ui.edit.phone")} errors={err("phone")}>
                <Input id="eo-phone" type="tel" inputMode="tel" autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} aria-invalid={err("phone").length > 0 || undefined} />
              </FormField>
              <FormField id="eo-email" label={t("adminOrders.ui.edit.email")} errors={err("email")}>
                <Input id="eo-email" type="email" inputMode="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={err("email").length > 0 || undefined} />
              </FormField>
              <div className="flex flex-col gap-1">
                <OptionSelect id="eo-city" label={t("adminOrders.ui.edit.city")} value={cityId} onValueChange={setCityId} options={cityOptions.map((c) => ({ value: String(c.id), label: c.name }))} />
                {err("cityId")[0] ? (
                  <p role="alert" className="text-sm text-destructive">
                    {err("cityId")[0]}
                  </p>
                ) : null}
              </div>
            </div>
            <FormField id="eo-address" label={t("adminOrders.ui.edit.address")} errors={err("addressLine")}>
              <Textarea id="eo-address" rows={2} maxLength={300} value={addressLine} onChange={(e) => setAddressLine(e.target.value)} aria-invalid={err("addressLine").length > 0 || undefined} />
            </FormField>
            <FormField
              id="eo-delivery-fee"
              label={t("adminOrders.ui.edit.deliveryFee")}
              hint={t("adminOrders.ui.edit.deliveryFeeHint")}
              errors={err("deliveryFee")}
            >
              <Input
                id="eo-delivery-fee"
                type="number"
                inputMode="numeric"
                min={0}
                className="max-w-44"
                value={deliveryFeeInput}
                onChange={(e) => setDeliveryFeeInput(e.target.value)}
                aria-invalid={err("deliveryFee").length > 0 || undefined}
              />
            </FormField>
            <FormField id="eo-notes" label={t("adminOrders.ui.edit.notes")} errors={err("notes")}>
              <Textarea id="eo-notes" rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </FormField>
          </FieldGroup>
        </CardContent>
      </Card>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" asChild>
          <Link href={`/admin/orders/${order.id}`}>{t("adminOrders.ui.edit.discard")}</Link>
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? <Spinner /> : null}
          {saving ? t("adminOrders.ui.edit.saving") : t("adminOrders.ui.edit.save")}
        </Button>
      </div>
    </form>
  );
}

"use client";

import Search from "lucide-react/icons/search";
import SlidersHorizontal from "lucide-react/icons/sliders-horizontal";
import X from "lucide-react/icons/x";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { OptionSelect } from "@/components/admin/fields";
import { FormField } from "@/components/admin/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { t } from "@/i18n";
import { ORDER_STATUSES } from "@/shared/orders";
import { paymentMethodText, statusText } from "./order-text";

export interface OrderFilterValues {
  q?: string;
  status?: string;
  paymentMethod?: string;
  cityId?: number;
  from?: string;
  to?: string;
}

const ALL = "all";

// FR-A3.1: search + status / payment / city / date filters. Values live in the URL.
export function OrderFilters({ values, cities }: { values: OrderFilterValues; cities: Array<{ id: number; name: string }> }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(values.q ?? "");
  const [status, setStatus] = useState(values.status ?? ALL);
  const [payment, setPayment] = useState(values.paymentMethod ?? ALL);
  const [city, setCity] = useState(values.cityId ? String(values.cityId) : ALL);
  const [from, setFrom] = useState(values.from ?? "");
  const [to, setTo] = useState(values.to ?? "");
  const active = Boolean(values.q || values.status || values.paymentMethod || values.cityId || values.from || values.to);

  function apply() {
    const sp = new URLSearchParams();
    if (q.trim()) sp.set("q", q.trim());
    if (status !== ALL) sp.set("status", status);
    if (payment !== ALL) sp.set("paymentMethod", payment);
    if (city !== ALL) sp.set("cityId", city);
    if (from) sp.set("from", from);
    if (to) sp.set("to", to);
    const s = sp.toString();
    startTransition(() => router.push(`/admin/orders${s ? `?${s}` : ""}`));
  }

  return (
    <form
      role="search"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
      className="mb-4 flex flex-col gap-3 rounded-xl border bg-card p-3 sm:p-4"
    >
      <InputGroup>
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
        <InputGroupInput
          type="search"
          name="q"
          aria-label={t("adminOrders.ui.search.label")}
          placeholder={t("adminOrders.ui.search.placeholder")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          enterKeyHint="search"
          autoComplete="off"
        />
      </InputGroup>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <OptionSelect
          id="of-status"
          label={t("adminOrders.ui.filter.status")}
          value={status}
          onValueChange={setStatus}
          options={[{ value: ALL, label: t("adminOrders.ui.filter.allStatuses") }, ...ORDER_STATUSES.map((s) => ({ value: s, label: statusText(s) }))]}
        />
        <OptionSelect
          id="of-payment"
          label={t("adminOrders.ui.filter.payment")}
          value={payment}
          onValueChange={setPayment}
          options={[{ value: ALL, label: t("adminOrders.ui.filter.allMethods") }, ...(["cod", "jazzcash", "easypaisa"] as const).map((m) => ({ value: m, label: paymentMethodText(m) }))]}
        />
        <OptionSelect
          id="of-city"
          label={t("adminOrders.ui.filter.city")}
          value={city}
          onValueChange={setCity}
          options={[{ value: ALL, label: t("adminOrders.ui.filter.allCities") }, ...cities.map((c) => ({ value: String(c.id), label: c.name }))]}
        />
        <FormField id="of-from" label={t("adminOrders.ui.filter.from")}>
          <Input id="of-from" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
        </FormField>
        <FormField id="of-to" label={t("adminOrders.ui.filter.to")}>
          <Input id="of-to" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        </FormField>
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {active ? (
          <Button type="button" variant="ghost" disabled={pending} onClick={() => startTransition(() => router.push("/admin/orders"))}>
            <X aria-hidden />
            {t("adminOrders.ui.filter.clear")}
          </Button>
        ) : null}
        <Button type="submit" disabled={pending}>
          {pending ? <Spinner /> : <SlidersHorizontal aria-hidden />}
          {t("adminOrders.ui.filter.apply")}
        </Button>
      </div>
    </form>
  );
}

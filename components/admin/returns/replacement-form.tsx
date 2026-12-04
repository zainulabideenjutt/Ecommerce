"use client";

import Info from "lucide-react/icons/info";
import Minus from "lucide-react/icons/minus";
import PackageOpen from "lucide-react/icons/package-open";
import Plus from "lucide-react/icons/plus";
import Search from "lucide-react/icons/search";
import Trash2 from "lucide-react/icons/trash-2";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { adminOrdersApi, errorText } from "@/client/admin-orders";
import { adminReturnsApi } from "@/client/admin-returns";
import { ItemThumb } from "@/components/store/orders/order-parts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { t } from "@/i18n";
import type { AdminVariantOption } from "@/shared/admin-orders";
import { CART_MAX_ITEM_QUANTITY, CART_MAX_LINES } from "@/shared/cart";
import { formatPKR } from "@/shared/money";
import { displayPhone } from "@/shared/phone";

interface Line {
  variantId: number;
  productName: string;
  variantLabel: string;
  image: AdminVariantOption["image"];
  stock: number;
  quantity: number;
}

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

const clampQty = (n: number) => Math.min(CART_MAX_ITEM_QUANTITY, Math.max(1, Math.floor(n) || 1));

export interface ReplacementFormProps {
  returnId: number;
  orderNumber: string;
  customerName: string;
  phone: string;
  address: string;
  returned: Array<{ key: number; label: string; quantity: number }>;
}

// D5: staff pick the replacement items; the server copies customer and address, prices it at Rs. 0,
// reserves stock and links it back (Stitch "Admin Create Replacement Order").
export function ReplacementForm({ returnId, customerName, phone, address, returned }: ReplacementFormProps) {
  const router = useRouter();
  const [lines, setLines] = useState<Line[]>([]);
  const [search, setSearch] = useState("");
  const term = useDebounced(search.trim(), 300);
  const [results, setResults] = useState<AdminVariantOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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

  function add(v: AdminVariantOption) {
    setLines((ls) => {
      if (ls.some((l) => l.variantId === v.variantId)) return ls.map((l) => (l.variantId === v.variantId ? { ...l, quantity: clampQty(l.quantity + 1) } : l));
      if (ls.length >= CART_MAX_LINES) return ls;
      return [...ls, { variantId: v.variantId, productName: v.productName, variantLabel: v.variantLabel, image: v.image, stock: v.stock, quantity: 1 }];
    });
    setError(null);
  }
  const setQty = (variantId: number, q: number) => setLines((ls) => ls.map((l) => (l.variantId === variantId ? { ...l, quantity: clampQty(q) } : l)));
  const remove = (variantId: number) => setLines((ls) => ls.filter((l) => l.variantId !== variantId));
  const count = lines.reduce((n, l) => n + l.quantity, 0);

  async function create() {
    if (lines.length === 0) return setError(t("returns.ui.replacement.needItems"));
    setSaving(true);
    setError(null);
    try {
      const res = await adminReturnsApi.createReplacement(returnId, { items: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })) });
      toast.success(t("returns.ui.replacement.created", { number: res.orderNumber }));
      router.push(`/admin/orders/${res.orderId}`);
    } catch (e) {
      setError(errorText(e, t("adminOrders.ui.actionFailed")));
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <Alert className="border-brand/30 bg-brand-soft text-brand-soft-foreground">
        <Info aria-hidden />
        <AlertDescription className="text-brand-soft-foreground">{t("returns.ui.replacement.banner")}</AlertDescription>
      </Alert>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle>
                <h2>{t("returns.ui.replacement.shipTo")}</h2>
              </CardTitle>
              <Badge variant="secondary">{t("returns.ui.replacement.copied")}</Badge>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-4 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-muted-foreground">{t("returns.ui.replacement.customer")}</dt>
                  <dd className="font-medium">{customerName}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">{t("returns.ui.replacement.phone")}</dt>
                  <dd className="font-medium tabular-nums">{displayPhone(phone)}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-muted-foreground">{t("returns.ui.replacement.address")}</dt>
                  <dd className="font-medium break-words">{address}</dd>
                </div>
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>{t("returns.ui.replacement.returnedItems")}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="flex flex-col gap-2">
                {returned.map((r) => (
                  <li key={r.key} className="flex items-center justify-between gap-3 rounded-lg border bg-surface px-3 py-2.5 text-sm">
                    <span className="flex min-w-0 items-center gap-2 font-medium">
                      <PackageOpen aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                      <span className="truncate">
                        {r.label} × {r.quantity}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">{t("returns.ui.replacement.original")}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>{t("returns.ui.replacement.items")}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <InputGroup className="h-11 lg:h-10">
                <InputGroupAddon>{searching ? <Spinner /> : <Search aria-hidden />}</InputGroupAddon>
                <InputGroupInput
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("returns.ui.replacement.search")}
                  aria-label={t("returns.ui.replacement.search")}
                />
              </InputGroup>
              {results.length > 0 ? (
                <ul className="flex flex-col divide-y rounded-lg border" aria-label={t("returns.ui.replacement.results")}>
                  {results.map((v) => (
                    <li key={v.variantId} className="flex items-center gap-3 p-3">
                      <ItemThumb image={v.image} className="w-11" sizes="44px" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{v.productName}</p>
                        <p className="text-xs text-muted-foreground">
                          {v.variantLabel || v.sku} · <span className={v.stock > 0 ? "text-brand" : "text-destructive"}>{t("returns.ui.replacement.inStock", { count: v.stock })}</span>
                        </p>
                      </div>
                      <Button type="button" size="sm" className="h-11 lg:h-8" disabled={v.stock <= 0} onClick={() => add(v)} aria-label={t("returns.ui.replacement.addAria", { name: `${v.productName} ${v.variantLabel}` })}>
                        {t("returns.ui.replacement.add")}
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : term.length >= 2 && !searching ? (
                <p className="text-sm text-muted-foreground">{t("returns.ui.replacement.noResults")}</p>
              ) : null}

              {lines.length > 0 ? (
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full text-sm" data-testid="replacement-lines">
                    <thead className="bg-surface/60 text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-semibold">{t("returns.ui.replacement.product")}</th>
                        <th className="px-3 py-2 font-semibold max-sm:hidden">{t("returns.ui.replacement.variant")}</th>
                        <th className="px-3 py-2 font-semibold">{t("returns.ui.replacement.qty")}</th>
                        <th className="px-3 py-2 font-semibold max-sm:hidden">{t("returns.ui.replacement.stockLeft")}</th>
                        <th className="w-12 px-3 py-2">
                          <span className="sr-only">{t("returns.ui.replacement.remove")}</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {lines.map((l) => (
                        <tr key={l.variantId} className="border-t">
                          <td className="px-3 py-2 font-medium">
                            {l.productName}
                            <span className="block text-xs font-normal text-muted-foreground sm:hidden">{l.variantLabel}</span>
                          </td>
                          <td className="px-3 py-2 text-muted-foreground max-sm:hidden">{l.variantLabel}</td>
                          <td className="px-3 py-2">
                            <div className="inline-flex items-center rounded-md border">
                              <Button type="button" variant="ghost" size="icon" className="size-11 lg:size-8" onClick={() => setQty(l.variantId, l.quantity - 1)} disabled={l.quantity <= 1} aria-label={t("returns.ui.replacement.less")}>
                                <Minus />
                              </Button>
                              <span className="w-6 text-center tabular-nums">{l.quantity}</span>
                              <Button type="button" variant="ghost" size="icon" className="size-11 lg:size-8" onClick={() => setQty(l.variantId, l.quantity + 1)} aria-label={t("returns.ui.replacement.more")}>
                                <Plus />
                              </Button>
                            </div>
                          </td>
                          <td className="px-3 py-2 tabular-nums max-sm:hidden">{t("returns.ui.replacement.left", { count: Math.max(0, l.stock - l.quantity) })}</td>
                          <td className="px-3 py-2">
                            <Button type="button" variant="ghost" size="icon" className="size-11 lg:size-8" onClick={() => remove(l.variantId)} aria-label={t("returns.ui.replacement.removeAria", { name: l.productName })}>
                              <Trash2 />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0">
          <Card className="lg:sticky lg:top-20">
            <CardHeader>
              <CardTitle>
                <h2>{t("returns.ui.replacement.summary")}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              <dl className="flex flex-col gap-2">
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">{t("returns.ui.replacement.itemsCount")}</dt>
                  <dd className="tabular-nums" data-testid="replacement-count">{count}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">{t("returns.ui.replacement.price")}</dt>
                  <dd className="tabular-nums">{formatPKR(0)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">{t("returns.ui.replacement.delivery")}</dt>
                  <dd className="tabular-nums">{formatPKR(0)}</dd>
                </div>
                <Separator className="my-1" />
                <div className="flex justify-between text-base font-semibold">
                  <dt>{t("returns.ui.total")}</dt>
                  <dd className="tabular-nums">{formatPKR(0)}</dd>
                </div>
              </dl>
              {error ? (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              ) : null}
              <Button type="button" className="h-11 w-full" disabled={saving} onClick={() => void create()}>
                {saving ? <Spinner /> : null}
                {t("returns.ui.createReplacement")}
              </Button>
              <Button asChild variant="ghost" className="h-11 w-full lg:h-10">
                <Link href={`/admin/returns/${returnId}`}>{t("returns.ui.cancel")}</Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

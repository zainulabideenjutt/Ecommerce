"use client";

import { useForm } from "@tanstack/react-form";
import Plus from "lucide-react/icons/plus";
import X from "lucide-react/icons/x";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ApiError, adminFetch, parseRupees, rupeesText } from "@/client/admin-api";
import { ChoiceChips, OptionSelect, SwitchField } from "@/components/admin/fields";
import { FormField } from "@/components/admin/form-field";
import { RichTextEditor } from "@/components/admin/rich-text-editor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import type { AdminProduct } from "@/server/services/products";
import type { AttributeWithValues, CategoryTreeNode } from "@/server/services/taxonomy";
import type { ProductStatus } from "@/shared/catalog";
import { slugify } from "@/shared/slug";
import { StockAdjustButton } from "./stock-adjust";
import { StockHistoryButton } from "./stock-history";
import { TagPicker, type TagOption } from "./tag-picker";

export interface EditorLookups {
  categories: CategoryTreeNode[];
  brands: { id: number; name: string }[];
  sizeGuides: { id: number; name: string }[];
  tags: TagOption[];
  attributes: AttributeWithValues[];
}

interface VariantDraft {
  key: string;
  id?: number;
  label: string;
  optionValueIds: number[];
  sku: string;
  price: string;
  stock: string;
  currentStock: number | null;
  isActive: boolean;
}

interface Values {
  name: string;
  slug: string;
  categoryId: string;
  brandId: string;
  sizeGuideId: string;
  tagIds: number[];
  status: ProductStatus;
  isFeatured: boolean;
  descriptionHtml: string;
  price: string;
  salePrice: string;
  saleStart: string;
  saleEnd: string;
  hasOptions: boolean;
  selected: Record<string, number[]>;
  variants: VariantDraft[];
  weightGrams: string;
  gstPercent: string;
  codDisabled: boolean;
  specifications: { label: string; value: string }[];
  metaTitle: string;
  metaDescription: string;
}

const statusOptions = [
  { value: "draft", label: "Draft: not in the shop yet" },
  { value: "published", label: "Published: in the shop" },
  { value: "hidden", label: "Hidden: taken out of the shop" },
];

// Sale dates are whole days in Pakistan time.
const PKT = "+05:00";
const dayStart = (d: string) => (d ? Date.parse(`${d}T00:00:00${PKT}`) : null);
const dayEnd = (d: string) => (d ? Date.parse(`${d}T23:59:59${PKT}`) : null);
const toDay = (ms: number | null) => (ms ? new Date(ms + 5 * 3600_000).toISOString().slice(0, 10) : "");

const comboKey = (ids: number[]) => [...ids].sort((a, b) => a - b).join("-") || "default";

function initialValues(product: AdminProduct | undefined): Values {
  const variants: VariantDraft[] = (product?.variants ?? []).map((v) => ({
    key: comboKey(v.optionValueIds),
    id: v.id,
    label: v.options.map((o) => o.value).join(" / ") || "Default",
    optionValueIds: v.optionValueIds,
    sku: v.sku,
    price: rupeesText(v.price),
    stock: "",
    currentStock: v.stock,
    isActive: v.isActive,
  }));
  const selected: Record<string, number[]> = {};
  for (const v of product?.variants ?? []) {
    for (const o of v.options) {
      const list = (selected[o.attributeId] ??= []);
      if (!list.includes(o.valueId)) list.push(o.valueId);
    }
  }
  const hasOptions = variants.some((v) => v.optionValueIds.length > 0);
  if (!hasOptions && variants.length === 0) {
    variants.push({
      key: "default",
      label: "Default",
      optionValueIds: [],
      sku: "",
      price: "",
      stock: "",
      currentStock: null,
      isActive: true,
    });
  }
  return {
    name: product?.name ?? "",
    slug: product?.slug ?? "",
    categoryId: product ? String(product.categoryId) : "",
    brandId: product?.brandId ? String(product.brandId) : "none",
    sizeGuideId: product?.sizeGuideId ? String(product.sizeGuideId) : "category",
    tagIds: product?.tags.map((t) => t.id) ?? [],
    status: product?.status ?? "draft",
    isFeatured: product?.isFeatured ?? false,
    descriptionHtml: product?.descriptionHtml ?? "",
    price: rupeesText(product?.price),
    salePrice: rupeesText(product?.salePrice),
    saleStart: toDay(product?.saleStartsAt ?? null),
    saleEnd: toDay(product?.saleEndsAt ?? null),
    hasOptions,
    selected,
    variants,
    weightGrams: product?.weightGrams ? String(product.weightGrams) : "",
    gstPercent: product?.gstPercent != null ? String(product.gstPercent) : "",
    codDisabled: product?.codDisabled ?? false,
    specifications: product?.specifications ?? [],
    metaTitle: product?.metaTitle ?? "",
    metaDescription: product?.metaDescription ?? "",
  };
}

/** Rebuilds the variant rows for the chosen sizes/colours, keeping rows that still match. */
function buildVariants(
  attributes: AttributeWithValues[],
  selected: Record<string, number[]>,
  current: VariantDraft[],
  all: AdminProduct["variants"],
  base: string,
): VariantDraft[] {
  const groups = attributes
    .map((a) => ({ a, values: a.values.filter((v) => selected[a.id]?.includes(v.id)) }))
    .filter((g) => g.values.length > 0);
  if (groups.length === 0) return [];
  let combos: { ids: number[]; labels: string[]; slugs: string[] }[] = [{ ids: [], labels: [], slugs: [] }];
  for (const g of groups) {
    combos = combos.flatMap((c) =>
      g.values.map((v) => ({ ids: [...c.ids, v.id], labels: [...c.labels, v.value], slugs: [...c.slugs, v.slug] })),
    );
  }
  return combos.map((c) => {
    const key = comboKey(c.ids);
    const existingRow = current.find((r) => r.key === key);
    if (existingRow) return existingRow;
    const saved = all.find((v) => comboKey(v.optionValueIds) === key);
    const auto = [base, ...c.slugs].filter(Boolean).join("-").toUpperCase().replace(/[^A-Z0-9._-]/g, "");
    return {
      key,
      id: saved?.id,
      label: c.labels.join(" / "),
      optionValueIds: c.ids,
      sku: saved?.sku ?? auto,
      price: rupeesText(saved?.price),
      stock: "",
      currentStock: saved ? saved.stock : null,
      isActive: saved ? saved.isActive : true,
    };
  });
}

function Section({
  title,
  kicker,
  description,
  headerBadge,
  compact,
  children,
}: {
  /** Side-column cards use a small uppercase heading. */
  compact?: boolean;
  title: string;
  kicker?: string;
  description?: string;
  headerBadge?: ReactNode;
  children: ReactNode;
}) {
  const id = `sec-${slugify(title)}`;
  return (
    <Card role="region" aria-labelledby={id}>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="min-w-0">
          {kicker ? (
            <p className="mb-0.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{kicker}</p>
          ) : null}
          <CardTitle>
            <h2 id={id} className={compact ? "text-xs font-semibold tracking-wider text-muted-foreground uppercase" : undefined}>
              {title}
            </h2>
          </CardTitle>
          {description ? <CardDescription className="mt-1">{description}</CardDescription> : null}
        </div>
        {headerBadge ? <div className="shrink-0">{headerBadge}</div> : null}
      </CardHeader>
      <CardContent>
        <FieldGroup>{children}</FieldGroup>
      </CardContent>
    </Card>
  );
}

export function ProductEditor({
  product,
  lookups,
  photosSlot,
}: {
  product?: AdminProduct;
  lookups: EditorLookups;
  photosSlot?: ReactNode;
}) {
  const router = useRouter();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [stocks, setStocks] = useState<Record<number, number>>({});
  const skuBase = useMemo(() => product?.variants[0]?.sku.split("-")[0] ?? "", [product]);

  const categoryOptions = lookups.categories.flatMap((c) => [
    { value: String(c.id), label: c.name },
    ...c.children.map((s) => ({ value: String(s.id), label: `${c.name} › ${s.name}` })),
  ]);
  const categorySlugById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of lookups.categories) {
      map.set(String(c.id), c.slug);
      for (const s of c.children) map.set(String(s.id), s.slug);
    }
    return map;
  }, [lookups.categories]);
  const brandOptions = [{ value: "none", label: "No brand" }, ...lookups.brands.map((b) => ({ value: String(b.id), label: b.name }))];
  const err = (key: string) => fieldErrors[key] ?? [];

  const form = useForm({
    defaultValues: initialValues(product),
    onSubmit: async ({ value }) => {
      setFormError(null);
      const fields: Record<string, string[]> = {};
      const need = (key: string, msg: string) => (fields[key] ??= []).push(msg);
      const price = parseRupees(value.price);
      const salePrice = parseRupees(value.salePrice);
      if (!value.name.trim()) need("name", "Enter the product name.");
      if (!value.categoryId) need("categoryId", "Choose a category.");
      if (price === null || Number.isNaN(price) || price <= 0) need("price", "Enter the price in rupees, like 4999.");
      if (Number.isNaN(salePrice)) need("salePrice", "Enter the sale price in rupees, or leave it empty.");
      if (value.hasOptions && value.variants.length === 0) need("variants", "Pick at least one size or colour.");
      if (value.hasOptions && value.variants.length > 0 && !value.variants.some((v) => v.isActive)) {
        need("variants", "Keep at least one variant active.");
      }
      const variants = value.variants.map((v, i) => {
        const vp = parseRupees(v.price);
        if (!v.sku.trim()) need(`variants.${i}.sku`, "Enter a SKU.");
        if (Number.isNaN(vp)) need(`variants.${i}.price`, "Use rupees, like 5299.");
        const stock = v.id ? undefined : v.stock.trim() === "" ? 0 : Number(v.stock);
        if (stock !== undefined && (!Number.isInteger(stock) || stock < 0)) need(`variants.${i}.stock`, "Use 0 or more.");
        return {
          id: v.id,
          sku: v.sku.trim(),
          price: vp,
          optionValueIds: v.optionValueIds,
          stock,
          isActive: value.hasOptions ? v.isActive : true,
        };
      });
      if (Object.keys(fields).length) {
        setFieldErrors(fields);
        setFormError("Please check the highlighted fields.");
        return;
      }
      const body = {
        name: value.name.trim(),
        slug: value.slug.trim() || undefined,
        categoryId: Number(value.categoryId),
        brandId: value.brandId === "none" ? null : Number(value.brandId),
        sizeGuideId: value.sizeGuideId === "category" ? null : Number(value.sizeGuideId),
        tagIds: value.tagIds,
        status: value.status,
        isFeatured: value.isFeatured,
        descriptionHtml: value.descriptionHtml,
        price,
        salePrice,
        saleStartsAt: salePrice ? dayStart(value.saleStart) : null,
        saleEndsAt: salePrice ? dayEnd(value.saleEnd) : null,
        weightGrams: value.weightGrams ? Number(value.weightGrams) : null,
        gstPercent: value.gstPercent === "" ? null : Number(value.gstPercent),
        codDisabled: value.codDisabled,
        specifications: value.specifications.filter((s) => s.label.trim() && s.value.trim()),
        metaTitle: value.metaTitle,
        metaDescription: value.metaDescription,
        variants: value.hasOptions ? variants : variants.slice(0, 1).map((v) => ({ ...v, optionValueIds: [], isActive: true })),
      };
      try {
        if (product) {
          await adminFetch(`/products/${product.id}`, { method: "PATCH", json: body });
          setFieldErrors({});
          toast.success("Product saved");
          router.refresh();
        } else {
          const created = await adminFetch<AdminProduct>("/products", { json: body });
          toast.success("Product added", { description: "Now add its photos." });
          router.push(`/admin/products/${created.id}`);
        }
      } catch (e) {
        if (e instanceof ApiError) {
          setFieldErrors(e.fields);
          setFormError(Object.keys(e.fields).length ? "Please check the highlighted fields." : e.message);
        } else {
          setFormError("That didn't work. Check your connection and try again.");
        }
      }
    },
  });

  return (
    <form
      id="product-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit();
      }}
      className="flex flex-col gap-6"
    >
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Main Left Column (8 cols) */}
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-8">
          <Section kicker="01 / General Info" title="Product identity & story">
            <div className="grid gap-4 sm:grid-cols-2">
              <form.Field name="name">
                {(f) => (
                  <FormField id="p-name" label="Name" errors={err("name")}>
                    <Input id="p-name" autoComplete="off" value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} />
                  </FormField>
                )}
              </form.Field>
              <form.Field name="slug">
                {(f) => (
                  <FormField id="p-slug" label="URL name" hint="Leave empty to make one from the name." errors={err("slug")}>
                    <Input id="p-slug" autoComplete="off" autoCapitalize="none" value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} />
                  </FormField>
                )}
              </form.Field>
            </div>
            <form.Field name="descriptionHtml">
              {(f) => <RichTextEditor id="p-desc" label="Description" value={f.state.value} onChange={f.handleChange} />}
            </form.Field>
          </Section>

          {photosSlot}

          <Section
            kicker="03 / Pricing & Logistics"
            title="Pricing, tax & shipping weight"
            description="In rupees. Prices include GST unless your store settings say otherwise."
            headerBadge={
              <form.Subscribe selector={(s) => [s.values.price, s.values.salePrice] as const}>
                {([p, sp]) => {
                  const baseP = parseRupees(p);
                  const saleP = parseRupees(sp);
                  if (!baseP || !saleP || Number.isNaN(baseP) || Number.isNaN(saleP) || saleP >= baseP) return null;
                  const pct = Math.round(((baseP - saleP) / baseP) * 100);
                  return pct > 0 ? <Badge variant="destructive">Save {pct}%</Badge> : null;
                }}
              </form.Subscribe>
            }
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <form.Field name="price">
                {(f) => (
                  <FormField id="p-price" label="Price (Rs.)" errors={err("price")}>
                    <Input id="p-price" inputMode="decimal" placeholder="e.g. 4999" value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} />
                  </FormField>
                )}
              </form.Field>
              <form.Field name="salePrice">
                {(f) => (
                  <FormField id="p-sale" label="Sale price (Rs., optional)" errors={err("salePrice")}>
                    <Input id="p-sale" inputMode="decimal" placeholder="e.g. 3999" value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} />
                  </FormField>
                )}
              </form.Field>
            </div>
            <form.Subscribe selector={(s) => s.values.salePrice}>
              {(sale) =>
                sale.trim() ? (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <form.Field name="saleStart">
                      {(f) => (
                        <FormField id="p-sale-start" label="Sale starts (optional)" hint="Empty means it starts now." errors={err("saleStartsAt")}>
                          <Input id="p-sale-start" type="date" value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} />
                        </FormField>
                      )}
                    </form.Field>
                    <form.Field name="saleEnd">
                      {(f) => (
                        <FormField id="p-sale-end" label="Sale ends (optional)" hint="Empty means it runs until you remove it." errors={err("saleEndsAt")}>
                          <Input id="p-sale-end" type="date" value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} />
                        </FormField>
                      )}
                    </form.Field>
                  </div>
                ) : null
              }
            </form.Subscribe>
            <div className="grid gap-4 sm:grid-cols-2">
              <form.Field name="weightGrams">
                {(f) => (
                  <FormField id="p-weight" label="Weight in grams (optional)" hint="Used to book the courier later." errors={err("weightGrams")}>
                    <Input id="p-weight" inputMode="numeric" value={f.state.value} onChange={(e) => f.handleChange(e.target.value.replace(/\D/g, ""))} />
                  </FormField>
                )}
              </form.Field>
              <form.Field name="gstPercent">
                {(f) => (
                  <FormField id="p-gst" label="GST % (optional)" hint="Shown on the invoice." errors={err("gstPercent")}>
                    <Input id="p-gst" inputMode="numeric" value={f.state.value} onChange={(e) => f.handleChange(e.target.value.replace(/\D/g, ""))} />
                  </FormField>
                )}
              </form.Field>
            </div>
          </Section>

          <Section
            kicker="04 / Inventory & SKUs"
            title="Variants matrix"
            description="Each variant has its own SKU and stock. Leave a variant's price empty to use the product price."
          >
            <form.Field name="hasOptions">
              {(f) => (
                <SwitchField
                  id="sw-comes-in-different-sizes-or-colours"
                  label="Comes in different sizes or colours"
                  checked={f.state.value}
                  onCheckedChange={(on) => {
                    f.handleChange(on);
                    const values = form.state.values;
                    form.setFieldValue(
                      "variants",
                      on
                        ? buildVariants(
                            lookups.attributes,
                            values.selected,
                            [],
                            product?.variants ?? [],
                            skuBase || slugify(values.name).split("-")[0]!.toUpperCase(),
                          )
                        : [
                            values.variants.find((v) => v.optionValueIds.length === 0) ?? {
                              key: "default",
                              label: "Default",
                              optionValueIds: [],
                              sku: values.variants[0]?.sku ?? "",
                              price: "",
                              stock: "",
                              currentStock: null,
                              isActive: true,
                            },
                          ],
                    );
                  }}
                />
              )}
            </form.Field>
            <form.Subscribe selector={(s) => [s.values.hasOptions, s.values.selected, s.values.variants, s.values.name] as const}>
              {([hasOptions, selected, variants, name]) => {
                const base = skuBase || slugify(name).split("-").slice(0, 2).join("-").toUpperCase();
                const setSelected = (attrId: number, ids: number[]) => {
                  const next = { ...selected, [attrId]: ids };
                  form.setFieldValue("selected", next);
                  form.setFieldValue("variants", buildVariants(lookups.attributes, next, variants, product?.variants ?? [], base));
                };
                const setRow = (key: string, patch: Partial<VariantDraft>) =>
                  form.setFieldValue(
                    "variants",
                    variants.map((v) => (v.key === key ? { ...v, ...patch } : v)),
                  );
                return (
                  <>
                    {hasOptions
                      ? lookups.attributes.map((a) => (
                          <div key={a.id} className="flex flex-col gap-2">
                            <span className="text-sm font-medium">{a.name}</span>
                            <ChoiceChips
                              label={a.name}
                              options={a.values.map((v) => ({ value: String(v.id), label: v.value, swatch: v.colorHex }))}
                              value={(selected[a.id] ?? []).map(String)}
                              onValueChange={(ids) => setSelected(a.id, ids.map(Number))}
                            />
                          </div>
                        ))
                      : null}
                    {err("variants")[0] ? (
                      <p role="alert" className="text-sm text-destructive">
                        {err("variants")[0]}
                      </p>
                    ) : null}
                    {variants.length ? (
                      <div className="overflow-hidden rounded-lg">
                        {/* 5-column matrix header on md+ */}
                        <div className="hidden bg-surface px-3 py-3 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase lg:grid lg:grid-cols-[minmax(5rem,0.9fr)_minmax(7.5rem,1.2fr)_minmax(5.5rem,0.8fr)_minmax(9.5rem,1.1fr)_3.25rem] lg:items-center lg:gap-2.5">
                          <span>Variant</span>
                          <span>SKU</span>
                          <span>{hasOptions ? "Price (Rs.)" : "—"}</span>
                          <span>Stock</span>
                          <span className="text-right">Active</span>
                        </div>
                        <ul className="flex flex-col max-lg:divide-y lg:[&>li:nth-child(even)]:bg-surface/50" aria-label="Variants">
                          {variants.map((v, i) => {
                            const stock = v.id ? (stocks[v.id] ?? v.currentStock ?? 0) : null;
                            const skuErr = err(`variants.${i}.sku`);
                            const priceErr = err(`variants.${i}.price`).concat(err(`variants.${i}.salePrice`));
                            const stockErr = err(`variants.${i}.stock`);
                            return (
                              <li
                                key={v.key}
                                className="grid grid-cols-1 gap-3 p-3 lg:grid-cols-[minmax(5rem,0.9fr)_minmax(7.5rem,1.2fr)_minmax(5.5rem,0.8fr)_minmax(9.5rem,1.1fr)_3.25rem] lg:items-center lg:gap-2.5"
                              >
                                <p className="text-sm font-medium">{hasOptions ? v.label : "Single variant"}</p>

                                <Field data-invalid={skuErr.length > 0 || undefined}>
                                  <FieldLabel htmlFor={`v-sku-${v.key}`} className="lg:sr-only">
                                    SKU
                                  </FieldLabel>
                                  <Input
                                    id={`v-sku-${v.key}`}
                                    aria-label={hasOptions ? `SKU for ${v.label}` : undefined}
                                    autoCapitalize="characters"
                                    autoComplete="off"
                                    className="font-mono text-xs"
                                    value={v.sku}
                                    onChange={(e) => setRow(v.key, { sku: e.target.value.toUpperCase() })}
                                  />
                                  {skuErr[0] ? <FieldError role="alert" errors={[{ message: skuErr[0] }]} /> : null}
                                </Field>

                                {hasOptions ? (
                                  <Field data-invalid={priceErr.length > 0 || undefined}>
                                    <FieldLabel htmlFor={`v-price-${v.key}`} className="lg:sr-only">
                                      Own price (Rs.)
                                    </FieldLabel>
                                    <Input
                                      id={`v-price-${v.key}`}
                                      aria-label={`Own price for ${v.label}, in rupees`}
                                      inputMode="decimal"
                                      placeholder="Same"
                                      className="tabular-nums"
                                      value={v.price}
                                      onChange={(e) => setRow(v.key, { price: e.target.value })}
                                    />
                                    {priceErr[0] ? <FieldError role="alert" errors={[{ message: priceErr[0] }]} /> : null}
                                  </Field>
                                ) : (
                                  <span className="hidden lg:block text-xs text-muted-foreground">—</span>
                                )}

                                {v.id ? (
                                  <div className="flex items-center justify-between gap-1.5 lg:justify-start">
                                    <Badge
                                      variant={(stock ?? 0) === 0 ? "destructive" : (stock ?? 0) <= 5 ? "warning" : "success"}
                                      className="tabular-nums"
                                    >
                                      {stock}
                                    </Badge>
                                    <div className="flex items-center gap-1">
                                      <StockAdjustButton
                                        variantId={v.id}
                                        label={v.sku}
                                        stock={stock ?? 0}
                                        onDone={(n) => setStocks((s) => ({ ...s, [v.id!]: n }))}
                                      />
                                      <StockHistoryButton variantId={v.id} label={v.sku} />
                                    </div>
                                  </div>
                                ) : (
                                  <Field data-invalid={stockErr.length > 0 || undefined}>
                                    <FieldLabel htmlFor={`v-stock-${v.key}`} className="lg:sr-only">
                                      Opening stock
                                    </FieldLabel>
                                    <Input
                                      id={`v-stock-${v.key}`}
                                      aria-label={hasOptions ? `Opening stock for ${v.label}` : undefined}
                                      inputMode="numeric"
                                      placeholder="0"
                                      className="tabular-nums"
                                      value={v.stock}
                                      onChange={(e) => setRow(v.key, { stock: e.target.value.replace(/\D/g, "") })}
                                    />
                                    {stockErr[0] ? <FieldError role="alert" errors={[{ message: stockErr[0] }]} /> : null}
                                  </Field>
                                )}

                                <div className="flex items-center justify-between lg:justify-end">
                                  <span className="text-xs text-muted-foreground lg:sr-only">Active</span>
                                  <Switch
                                    aria-label={`Active for ${v.label}`}
                                    checked={hasOptions ? v.isActive : true}
                                    disabled={!hasOptions || (v.isActive && variants.filter((x) => x.isActive).length <= 1)}
                                    onCheckedChange={(checked) => setRow(v.key, { isActive: checked })}
                                  />
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ) : null}
                    {product && product.variants.some((v) => v.isActive) && hasOptions ? (
                      <p className="text-sm text-muted-foreground">
                        Variants you switch off are preserved for past orders and stock history.
                      </p>
                    ) : null}
                  </>
                );
              }}
            </form.Subscribe>
          </Section>

          <Section kicker="05 / Specifications" title="Garment details" description="Short facts shown on the product page, like Fabric: Fleece.">
            <form.Field name="specifications" mode="array">
              {(f) => (
                <>
                  {f.state.value.map((_, i) => (
                    <div key={i} className="grid grid-cols-[1fr_1.4fr_auto] items-end gap-2">
                      <form.Field name={`specifications[${i}].label`}>
                        {(sf) => (
                          <FormField id={`spec-l-${i}`} label="Label">
                            <Input id={`spec-l-${i}`} value={sf.state.value} onChange={(e) => sf.handleChange(e.target.value)} />
                          </FormField>
                        )}
                      </form.Field>
                      <form.Field name={`specifications[${i}].value`}>
                        {(sf) => (
                          <FormField id={`spec-v-${i}`} label="Value">
                            <Input id={`spec-v-${i}`} value={sf.state.value} onChange={(e) => sf.handleChange(e.target.value)} />
                          </FormField>
                        )}
                      </form.Field>
                      <Button type="button" variant="ghost" size="icon" aria-label={`Remove specification ${i + 1}`} onClick={() => f.removeValue(i)}>
                        <X aria-hidden />
                      </Button>
                    </div>
                  ))}
                  <Button type="button" variant="outline" className="self-start" onClick={() => f.pushValue({ label: "", value: "" })}>
                    <Plus aria-hidden />
                    Add specification
                  </Button>
                </>
              )}
            </form.Field>
          </Section>
        </div>

        {/* Right Sidebar Column (4 cols) */}
        <aside className="flex min-w-0 flex-col gap-6 lg:col-span-4">
          <Section compact title="Status & visibility">
            <form.Field name="status">
              {(f) => <OptionSelect id="sel-status" label="Status" options={statusOptions} value={f.state.value} onValueChange={(v) => v && f.handleChange(v as ProductStatus)} />}
            </form.Field>
            <form.Field name="isFeatured">
              {(f) => (
                <SwitchField
                  id="sw-featured"
                  label="Featured"
                  hint="Shown in the featured section of the home page."
                  checked={f.state.value}
                  onCheckedChange={f.handleChange}
                />
              )}
            </form.Field>
          </Section>

          <Section compact title="Organization">
            <form.Field name="categoryId">
              {(f) => (
                <div className="flex flex-col gap-2">
                  <OptionSelect
                    id="sel-category"
                    label="Category"
                    placeholder="Choose a category"
                    options={categoryOptions}
                    value={f.state.value || null}
                    onValueChange={(v) => f.handleChange(v)}
                  />
                  {err("categoryId")[0] ? (
                    <p role="alert" className="text-sm text-destructive">
                      {err("categoryId")[0]}
                    </p>
                  ) : null}
                  {categoryOptions.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Add a category first, under Categories.</p>
                  ) : null}
                </div>
              )}
            </form.Field>
            <form.Field name="brandId">
              {(f) => <OptionSelect id="sel-brand" label="Brand" options={brandOptions} value={f.state.value} onValueChange={(v) => f.handleChange(v)} />}
            </form.Field>
            <form.Subscribe selector={(st) => st.values.categoryId}>
              {(categoryId) => {
                // FR-A2.7: a product uses its category's guide (or the parent's) unless overridden here.
                const parent = lookups.categories.find((p) => p.children.some((c) => String(c.id) === categoryId));
                const cat = lookups.categories.flatMap((p) => [p, ...p.children]).find((c) => String(c.id) === categoryId);
                const inheritedId = cat?.sizeGuideId ?? parent?.sizeGuideId ?? null;
                const inherited = lookups.sizeGuides.find((g) => g.id === inheritedId);
                return (
                  <form.Field name="sizeGuideId">
                    {(f) => (
                      <OptionSelect
                        id="sel-size-guide"
                        label="Size guide"
                        hint="Shoppers open it from Size guide on the product page."
                        options={[
                          { value: "category", label: inherited ? `Category's guide (${inherited.name})` : "Category's guide (none set)" },
                          ...lookups.sizeGuides.map((g) => ({ value: String(g.id), label: g.name })),
                        ]}
                        value={f.state.value}
                        onValueChange={(v) => f.handleChange(v || "category")}
                      />
                    )}
                  </form.Field>
                );
              }}
            </form.Subscribe>
            <form.Field name="tagIds">{(f) => <TagPicker tags={lookups.tags} value={f.state.value} onChange={f.handleChange} />}</form.Field>
          </Section>

          <Section compact title="COD control">
            <form.Field name="codDisabled">
              {(f) => (
                <SwitchField
                  id="sw-no-cash-on-delivery"
                  label="Disable Cash on Delivery"
                  hint="When enabled, customers must prepay via JazzCash or Easypaisa at checkout."
                  checked={f.state.value}
                  onCheckedChange={f.handleChange}
                />
              )}
            </form.Field>
          </Section>

          <Section
            compact
            title="Search engines (SEO)"
            description="Optional. Leave empty to use the product name and description."
          >
            <form.Field name="metaTitle">
              {(f) => (
                <FormField id="p-mt" label="Title" errors={err("metaTitle")}>
                  <Input id="p-mt" maxLength={70} value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} />
                </FormField>
              )}
            </form.Field>
            <form.Field name="metaDescription">
              {(f) => (
                <FormField id="p-md" label="Description" errors={err("metaDescription")}>
                  <Input id="p-md" maxLength={170} value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} />
                </FormField>
              )}
            </form.Field>
            <form.Subscribe
              selector={(s) => [s.values.name, s.values.slug, s.values.categoryId, s.values.metaTitle, s.values.metaDescription] as const}
            >
              {([name, slug, categoryId, metaTitle, metaDescription]) => {
                const catSlug = categorySlugById.get(categoryId) ?? "shop";
                const urlSlug = slug.trim() || slugify(name) || "product-slug";
                const previewTitle = metaTitle.trim() || name.trim() || "Product title";
                const previewDesc = metaDescription.trim() || "Product meta description will appear in search results.";
                return (
                  <div className="flex flex-col gap-1 rounded-lg border bg-muted/40 p-3">
                    <span className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                      Live search preview
                    </span>
                    <p className="truncate font-mono text-[11px] text-brand">
                      zainwear.pk/{catSlug}/{urlSlug}
                    </p>
                    <p className="truncate text-sm font-medium text-foreground">{previewTitle}</p>
                    <p className="line-clamp-2 text-xs text-muted-foreground">{previewDesc}</p>
                  </div>
                );
              }}
            </form.Subscribe>
          </Section>
        </aside>
      </div>

      <div
        className={cn(
          "sticky bottom-0 z-20 -mx-4 bg-background/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-card backdrop-blur md:bottom-4 md:mx-0 md:rounded-xl",
          // On wide screens the edit page saves from the header button; errors still show here.
          product && !formError && "lg:hidden",
        )}
      >
        <div className="flex items-center justify-between gap-3">
          <p role={formError ? "alert" : undefined} className={formError ? "text-sm text-destructive" : "hidden text-sm text-muted-foreground sm:block"}>
            {formError ?? (product ? "Changes are kept only after you save." : "Save the product, then add photos.")}
          </p>
          <form.Subscribe selector={(s) => s.isSubmitting}>
            {(isSubmitting) => (
              <Button type="submit" disabled={isSubmitting} className="ms-auto min-w-36">
                {isSubmitting ? <Spinner /> : null}
                {isSubmitting ? "Saving…" : product ? "Save product" : "Add product"}
              </Button>
            )}
          </form.Subscribe>
        </div>
      </div>
    </form>
  );
}

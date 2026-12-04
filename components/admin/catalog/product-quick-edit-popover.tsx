"use client";

import Pencil from "lucide-react/icons/pencil";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ApiError, adminFetch, parseRupees, rupeesText } from "@/client/admin-api";
import { OptionSelect } from "@/components/admin/fields";
import { FormField } from "@/components/admin/form-field";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import type { AdminProduct } from "@/server/services/products";

export function ProductQuickEditPopover({
  productId,
  productName,
  initialPrice,
  initialSalePrice,
  totalStock,
}: {
  productId: number;
  productName: string;
  initialPrice: number;
  initialSalePrice: number | null;
  totalStock: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState<AdminProduct | null>(null);
  const [price, setPrice] = useState(() => rupeesText(initialPrice));
  const [salePrice, setSalePrice] = useState(() => rupeesText(initialSalePrice));
  const [variantId, setVariantId] = useState("");
  const [stockSetTo, setStockSetTo] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function loadDetail() {
    setLoading(true);
    setError(null);
    try {
      const data = await adminFetch<AdminProduct>(`/products/${productId}`);
      setDetail(data);
      setPrice(rupeesText(data.price));
      setSalePrice(rupeesText(data.salePrice));
      const activeVariants = data.variants.filter((v) => v.isActive);
      const first = activeVariants[0] ?? data.variants[0];
      if (first) {
        setVariantId(String(first.id));
        setStockSetTo(String(first.stock));
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not load product details.");
    } finally {
      setLoading(false);
    }
  }

  function handleOpenChange(next: boolean) {
    if (saving) return;
    setOpen(next);
    if (next) {
      void loadDetail();
    } else {
      setError(null);
    }
  }

  const activeVariants = detail ? detail.variants.filter((v) => v.isActive) : [];
  const variantOptions = (activeVariants.length ? activeVariants : detail?.variants ?? []).map((v) => ({
    value: String(v.id),
    label: `${v.options.map((o) => o.value).join(" / ") || "Default"} (${v.sku})`,
  }));
  const selectedVariant = detail?.variants.find((v) => String(v.id) === variantId);

  async function save() {
    if (!detail) return;
    setError(null);
    const nextPrice = parseRupees(price);
    const nextSalePrice = parseRupees(salePrice);
    if (nextPrice === null || Number.isNaN(nextPrice) || nextPrice <= 0) {
      return setError("Enter a valid price in rupees, e.g. 4999.");
    }
    if (Number.isNaN(nextSalePrice) || (nextSalePrice !== null && nextSalePrice >= nextPrice)) {
      return setError("Sale price must be empty or lower than the regular price.");
    }
    const parsedStock = stockSetTo.trim() === "" ? null : Number(stockSetTo);
    if (parsedStock !== null && (!Number.isInteger(parsedStock) || parsedStock < 0)) {
      return setError("Stock must be a whole number (0 or more).");
    }

    setSaving(true);
    try {
      const priceChanged = nextPrice !== detail.price || nextSalePrice !== detail.salePrice;
      if (priceChanged) {
        await adminFetch(`/products/${productId}`, {
          method: "PATCH",
          json: {
            price: nextPrice,
            salePrice: nextSalePrice,
            ...(nextSalePrice === null ? { saleStartsAt: null, saleEndsAt: null } : {}),
          },
        });
      }
      if (selectedVariant && parsedStock !== null && parsedStock !== selectedVariant.stock) {
        await adminFetch(`/variants/${selectedVariant.id}/stock`, {
          method: "PATCH",
          json: { setTo: parsedStock, note: "Quick edit from products list" },
        });
      }
      toast.success(`${productName} updated`);
      setOpen(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? (Object.values(e.fields)[0]?.[0] ?? e.message) : "Could not save changes.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Quick edit ${productName}`}
          title="Quick edit price and stock"
          className="size-11 shrink-0 text-muted-foreground hover:text-foreground lg:size-7"
        >
          <Pencil aria-hidden className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-(--radix-popover-content-available-height) w-80 max-w-[calc(100vw-2rem)] overflow-y-auto">
        <PopoverHeader className="mb-3">
          <PopoverTitle className="truncate">{productName}</PopoverTitle>
          <PopoverDescription className="tabular-nums">Total stock: {totalStock}</PopoverDescription>
        </PopoverHeader>

        {loading && !detail ? (
          <div className="flex flex-col gap-3" role="status" aria-label="Loading quick edit">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <FieldGroup className="gap-3">
              <div className="grid grid-cols-2 gap-2.5">
                <FormField id={`qe-price-${productId}`} label="Price (Rs.)">
                  <Input
                    id={`qe-price-${productId}`}
                    inputMode="decimal"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                  />
                </FormField>
                <FormField id={`qe-sale-${productId}`} label="Sale (Rs.)">
                  <Input
                    id={`qe-sale-${productId}`}
                    inputMode="decimal"
                    placeholder="None"
                    value={salePrice}
                    onChange={(e) => setSalePrice(e.target.value)}
                  />
                </FormField>
              </div>

              {variantOptions.length > 0 ? (
                <>
                  {variantOptions.length > 1 ? (
                    <OptionSelect
                      id={`qe-var-${productId}`}
                      label="Variant"
                      options={variantOptions}
                      value={variantId}
                      onValueChange={(nextId) => {
                        setVariantId(nextId);
                        const match = detail?.variants.find((v) => String(v.id) === nextId);
                        if (match) setStockSetTo(String(match.stock));
                      }}
                    />
                  ) : null}
                  <FormField
                    id={`qe-stock-${productId}`}
                    label={variantOptions.length > 1 ? "Set variant stock" : "Set stock"}
                  >
                    <Input
                      id={`qe-stock-${productId}`}
                      inputMode="numeric"
                      value={stockSetTo}
                      onChange={(e) => setStockSetTo(e.target.value.replace(/\D/g, ""))}
                    />
                  </FormField>
                </>
              ) : null}

              {error ? (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              ) : null}

              <Button type="submit" disabled={saving || loading} className="w-full">
                {saving ? <Spinner /> : null}
                {saving ? "Saving…" : "Save changes"}
              </Button>
            </FieldGroup>
          </form>
        )}
      </PopoverContent>
    </Popover>
  );
}

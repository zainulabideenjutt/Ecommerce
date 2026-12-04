import type { StorefrontProductVariant } from "@/shared/storefront";

export function pickInitialVariant(
  variants: StorefrontProductVariant[],
  preferredColorLabel?: string | null,
): StorefrontProductVariant | null {
  if (variants.length === 0) return null;

  if (preferredColorLabel) {
    const normalized = preferredColorLabel.trim().toLowerCase();
    const colorMatches = variants.filter((v) =>
      v.options.some(
        (opt) => opt.attributeKind === "color" && opt.value.trim().toLowerCase() === normalized,
      ),
    );
    if (colorMatches.length > 0) {
      return (
        colorMatches.find((v) => v.isDefault && v.stock > 0) ??
        colorMatches.find((v) => v.stock > 0) ??
        colorMatches[0] ??
        null
      );
    }
  }

  return (
    variants.find((v) => v.isDefault && v.stock > 0) ??
    variants.find((v) => v.stock > 0) ??
    variants.find((v) => v.isDefault) ??
    variants[0] ??
    null
  );
}

export function optionsMapFromVariant(
  variant: StorefrontProductVariant | null,
): Record<number, number> {
  const map: Record<number, number> = {};
  if (!variant) return map;
  for (const opt of variant.options) {
    map[opt.attributeId] = opt.valueId;
  }
  return map;
}

export function findVariantForSelection(
  variants: StorefrontProductVariant[],
  selection: Record<number, number>,
  changedAttrId: number,
  changedValueId: number,
): StorefrontProductVariant | null {
  const entries = Object.entries(selection).map(([k, v]) => [Number(k), v] as const);

  // 1. Exact match for all selected attributes.
  const exact = variants.find((variant) =>
    entries.every(([attrId, valId]) =>
      variant.options.some((opt) => opt.attributeId === attrId && opt.valueId === valId),
    ),
  );
  if (exact) return exact;

  // 2. Graceful fallback: match the newly clicked option, preferring an in-stock variant.
  const withChanged = variants.filter((variant) =>
    variant.options.some(
      (opt) => opt.attributeId === changedAttrId && opt.valueId === changedValueId,
    ),
  );
  return withChanged.find((v) => v.stock > 0) ?? withChanged[0] ?? null;
}

export function isOptionInStock(
  variants: StorefrontProductVariant[],
  selectedOptions: Record<number, number>,
  attributeId: number,
  valueId: number,
): boolean {
  const otherEntries = Object.entries(selectedOptions)
    .map(([k, v]) => [Number(k), v] as const)
    .filter(([attrId]) => attrId !== attributeId);

  const matchingCombo = variants.filter(
    (variant) =>
      variant.options.some(
        (opt) => opt.attributeId === attributeId && opt.valueId === valueId,
      ) &&
      otherEntries.every(([attrId, valId]) =>
        variant.options.some((opt) => opt.attributeId === attrId && opt.valueId === valId),
      ),
  );
  if (matchingCombo.length > 0) {
    return matchingCombo.some((v) => v.stock > 0);
  }
  return variants.some(
    (variant) =>
      variant.stock > 0 &&
      variant.options.some(
        (opt) => opt.attributeId === attributeId && opt.valueId === valueId,
      ),
  );
}

export function formatVariantLabel(variant: StorefrontProductVariant | null): string | null {
  if (!variant || variant.options.length === 0) return null;
  return variant.options.map((o) => o.value).join(" / ");
}

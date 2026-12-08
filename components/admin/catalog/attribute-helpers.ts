import type { AttributeKind } from "@/shared/catalog";

// Shared wording for the Sizes & colours pages (FR-A2.6).

export function kindLabel(kind: AttributeKind): string {
  return kind === "size" ? "Size" : kind === "color" ? "Colour" : "Other";
}

/** "size", "colour", or the option type's own name for other kinds ("fit"). */
export function attributeNoun(attribute: { kind: AttributeKind; name: string }): string {
  if (attribute.kind === "size") return "size";
  if (attribute.kind === "color") return "colour";
  return attribute.name.trim().toLowerCase() || "value";
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "6 values · used by 24 products" */
export function usageLine(attribute: { values: unknown[]; productCount: number }): string {
  const used = attribute.productCount > 0 ? `used by ${plural(attribute.productCount, "product")}` : "not used yet";
  return `${plural(attribute.values.length, "value")} · ${used}`;
}

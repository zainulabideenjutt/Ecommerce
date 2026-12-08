import { z } from "zod";
import type { ImageSources } from "./images";

// Size guides (FR-4.3, FR-A2.7). Measurements are stored in cm; inches are worked out
// for display only. A guide is assigned to a category and optionally overridden on a
// product; the product page uses product → category → parent category.

export const SIZE_GUIDE_MAX_COLUMNS = 8;
export const SIZE_GUIDE_MAX_ROWS = 20;

const measurement = z
  .number()
  .min(0, "Measurements can't be negative")
  .max(500, "Measurements are in cm (500 at most)")
  .transform((v) => Math.round(v * 10) / 10)
  .nullable();

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters`)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();

export const sizeGuideRowSchema = z.object({
  size: z.string().trim().min(1, "Enter a size").max(20, "Keep sizes under 20 characters"),
  values: z.array(measurement).max(SIZE_GUIDE_MAX_COLUMNS),
});
export type SizeGuideRow = z.output<typeof sizeGuideRowSchema>;

const sizeGuideFields = {
  name: z.string().trim().min(1, "Enter a name").max(80, "Keep it under 80 characters"),
  columns: z
    .array(z.string().trim().min(1, "Name every measurement").max(30, "Keep measurement names under 30 characters"))
    .min(1, "Add at least one measurement")
    .max(SIZE_GUIDE_MAX_COLUMNS, `Use at most ${SIZE_GUIDE_MAX_COLUMNS} measurements`),
  rows: z
    .array(sizeGuideRowSchema)
    .min(1, "Add at least one size")
    .max(SIZE_GUIDE_MAX_ROWS, `Use at most ${SIZE_GUIDE_MAX_ROWS} sizes`),
  fitNote: optionalText(200),
  howToMeasureHtml: z.string().max(10_000, "The text is too long").optional(),
};

const checkShape = (v: { columns?: string[]; rows?: SizeGuideRow[] }, ctx: z.RefinementCtx) => {
  if (v.columns) {
    const seen = new Set<string>();
    v.columns.forEach((c, i) => {
      const k = c.toLowerCase();
      if (seen.has(k)) ctx.addIssue({ code: "custom", path: ["columns", i], message: "Each measurement needs a different name" });
      seen.add(k);
    });
  }
  if (v.rows) {
    const seen = new Set<string>();
    v.rows.forEach((r, i) => {
      const k = r.size.toLowerCase();
      if (seen.has(k)) ctx.addIssue({ code: "custom", path: ["rows", i, "size"], message: "Each size can appear once" });
      seen.add(k);
      if (v.columns && r.values.length !== v.columns.length) {
        ctx.addIssue({ code: "custom", path: ["rows", i, "values"], message: "Fill one value per measurement" });
      }
    });
  }
};

export const sizeGuideInputSchema = z.object(sizeGuideFields).superRefine(checkShape);
export type SizeGuideInput = z.input<typeof sizeGuideInputSchema>;

/** PATCH: columns and rows always travel together, as one table. */
export const sizeGuideUpdateSchema = z
  .object(sizeGuideFields)
  .partial()
  .superRefine((v, ctx) => {
    if ((v.columns === undefined) !== (v.rows === undefined)) {
      ctx.addIssue({ code: "custom", path: ["rows"], message: "Send the sizes and measurements together" });
    }
    checkShape(v, ctx);
  });
export type SizeGuideUpdate = z.input<typeof sizeGuideUpdateSchema>;

/** Category / product picker value: a guide id, or null for none (category) / "use the category's" (product). */
export const sizeGuideIdSchema = z.number().int().positive().nullable().optional();

export interface SizeGuideSummary {
  id: number;
  name: string;
  sizes: string[];
  columns: string[];
  categoryCount: number;
  productCount: number;
  updatedAt: number;
}

export interface SizeGuideDetail {
  id: number;
  name: string;
  columns: string[];
  rows: SizeGuideRow[];
  fitNote: string | null;
  howToMeasureHtml: string;
  image: ImageSources | null;
  imageKey: string | null;
  usedBy: { categories: { id: number; name: string; parentName: string | null }[]; products: { id: number; name: string }[] };
  updatedAt: number;
}

/** What the storefront panel needs. */
export interface PublicSizeGuide {
  name: string;
  columns: string[];
  rows: SizeGuideRow[];
  fitNote: string | null;
  howToMeasureHtml: string;
  image: ImageSources | null;
}

export type SizeUnit = "cm" | "in";

/** cm → display string in the chosen unit (one decimal, trailing .0 dropped). */
export function formatMeasurement(cm: number | null, unit: SizeUnit): string {
  if (cm === null) return "–";
  const v = unit === "in" ? Math.round((cm / 2.54) * 10) / 10 : cm;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

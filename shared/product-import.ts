// Product CSV import/export (FR-A2.5). One CSV row per SKU (variant); rows with the same
// product_slug make one product. Shared by the API and the admin import page.

export const PRODUCT_IMPORT_STATUSES = ["pending", "processing", "done", "failed"] as const;
export type ProductImportStatus = (typeof PRODUCT_IMPORT_STATUSES)[number];

export const IMPORT_MAX_BYTES = 5 * 1024 * 1024;
export const IMPORT_MAX_ROWS = 5000;

/**
 * Columns of the export and the template, in order. Only `sku` is always needed; `name`,
 * `category` and `price` are needed to create a new product. A column left out of the file
 * keeps the current value; an empty cell in a column that is present clears optional values.
 */
export const PRODUCT_CSV_COLUMNS = [
  "sku",
  "product_slug",
  "name",
  "category",
  "brand",
  "status",
  "featured",
  "price",
  "sale_price",
  "sale_starts",
  "sale_ends",
  "variant_price",
  "variant_sale_price",
  "stock",
  "options",
  "variant_active",
  "weight_grams",
  "variant_weight_grams",
  "gst_percent",
  "cod_disabled",
  "tags",
  "description_html",
  "meta_title",
  "meta_description",
] as const;
export type ProductCsvColumn = (typeof PRODUCT_CSV_COLUMNS)[number];

export interface ImportRowError {
  /** Line number in the file (the header is line 1). */
  row: number;
  sku: string;
  message: string;
}

export interface ProductImportSummary {
  id: number;
  fileName: string;
  status: ProductImportStatus;
  createdByName: string;
  totalRows: number;
  created: number;
  updated: number;
  unchanged: number;
  errorCount: number;
  /** Why the whole file failed (e.g. "The file has no sku column."). */
  failureMessage: string | null;
  createdAt: number;
  finishedAt: number | null;
}

export interface ProductImportDetail extends ProductImportSummary {
  errors: ImportRowError[];
}

import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import {
  PRODUCT_STATUSES,
  productInputSchema,
  productUpdateSchema,
  skuSchema,
  slugSchema,
  type ProductStatus,
} from "@/shared/catalog";
import { paisaToRupees, rupeesToPaisa } from "@/shared/money";
import {
  IMPORT_MAX_BYTES,
  IMPORT_MAX_ROWS,
  PRODUCT_CSV_COLUMNS,
  type ImportRowError,
  type ProductCsvColumn,
  type ProductImportDetail,
  type ProductImportSummary,
} from "@/shared/product-import";
import { slugify } from "@/shared/slug";
import type { DB } from "../db/client";
import {
  attributes,
  attributeValues,
  brands,
  categories,
  productImports,
  products,
  productTags,
  productVariants,
  tags,
  variantOptionValues,
} from "../db/schema";
import { CsvError, parseCsv, toCsv, type Cell } from "../lib/csv";
import { AppError, notFound, validationError } from "../lib/errors";
import { sanitizeRichText } from "../lib/sanitize";
import { getQueue, type Queue } from "../queue";
import { drainSoon } from "../queue/drain";
import { getStorage, type Storage } from "../storage";
import { logActivity, type Actor } from "./activity-log";
import { createProduct, getProduct, updateProduct, type AdminProduct } from "./products";
import { changeStock } from "./stock";

// Product CSV import and export (FR-A2.5). One row per SKU (variant); rows with the same
// product_slug form one product. Imports run in the products.import job and go through
// createProduct/updateProduct, so every product rule (unique SKUs, sale below price, one
// option per attribute…) still applies. Matching is by SKU, and a row that already matches
// the store changes nothing, so importing the same file twice is safe (idempotent).

const KARACHI_OFFSET_MS = 5 * 3_600_000;
const MAX_STORED_ERRORS = 1000;

export interface ImportDeps {
  storage?: Storage;
  queue?: Queue;
}

// ── Cell formats ────────────────────────────────────────────────────────────

const yesNo = (v: boolean) => (v ? "yes" : "no");

/** Unix ms → "2026-12-31 23:59" in Asia/Karachi. */
function karachiDateTime(ms: number | null): string {
  if (ms === null) return "";
  return new Date(ms + KARACHI_OFFSET_MS).toISOString().slice(0, 16).replace("T", " ");
}

class RowError extends Error {}

function parseMoney(raw: string, column: string): number | null {
  if (raw === "") return null;
  const cleaned = raw.replace(/^(rs\.?|pkr|₨)\s*/i, "").replace(/,/g, "").trim();
  const n = Number(cleaned);
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned) || !Number.isFinite(n)) {
    throw new RowError(`${column} must be an amount in rupees, like 2499.`);
  }
  if (n <= 0) throw new RowError(`${column} must be more than zero.`);
  if (n > 1_000_000) throw new RowError(`${column} must be Rs. 10,00,000 or less.`);
  return rupeesToPaisa(n);
}

function parseInteger(raw: string, column: string, min: number, max: number): number | null {
  if (raw === "") return null;
  if (!/^\d+$/.test(raw.replace(/,/g, ""))) throw new RowError(`${column} must be a whole number.`);
  const n = Number(raw.replace(/,/g, ""));
  if (n < min || n > max) throw new RowError(`${column} must be between ${min} and ${max.toLocaleString("en-US")}.`);
  return n;
}

function parseBool(raw: string, column: string): boolean | null {
  if (raw === "") return null;
  const v = raw.toLowerCase();
  if (["yes", "y", "true", "1"].includes(v)) return true;
  if (["no", "n", "false", "0"].includes(v)) return false;
  throw new RowError(`${column} must be yes or no.`);
}

/** "2026-12-31" or "2026-12-31 18:00" (Asia/Karachi). A date alone ends at 23:59. */
function parseDateTime(raw: string, column: string, endOfDay: boolean): number | null {
  if (raw === "") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?$/.exec(raw);
  if (!m) throw new RowError(`${column} must be a date like 2026-12-31 or 2026-12-31 18:00.`);
  const [, y, mo, d, h, mi] = m;
  const hour = h === undefined ? (endOfDay ? 23 : 0) : Number(h);
  const minute = mi === undefined ? (endOfDay ? 59 : 0) : Number(mi);
  const ms = Date.UTC(Number(y), Number(mo) - 1, Number(d), hour, minute) - KARACHI_OFFSET_MS;
  const check = new Date(ms + KARACHI_OFFSET_MS);
  if (check.getUTCDate() !== Number(d) || check.getUTCMonth() !== Number(mo) - 1 || hour > 23 || minute > 59) {
    throw new RowError(`${column} is not a real date.`);
  }
  return ms;
}

// ── Export ──────────────────────────────────────────────────────────────────

/** FR-A2.5: every product (not deleted) as CSV, one row per variant, in the import format. */
export function exportProductsCsv(db: DB): string {
  const productRows = db
    .select({ product: products, categorySlug: categories.slug, brandSlug: brands.slug })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(brands, eq(brands.id, products.brandId))
    .where(isNull(products.deletedAt))
    .orderBy(asc(products.id))
    .all();
  const productIds = productRows.map((r) => r.product.id);

  const variants = productIds.length
    ? db
        .select()
        .from(productVariants)
        .where(inArray(productVariants.productId, productIds))
        .orderBy(asc(productVariants.productId), desc(productVariants.isActive), asc(productVariants.sortOrder), asc(productVariants.id))
        .all()
    : [];
  const options = variants.length
    ? db
        .select({ variantId: variantOptionValues.variantId, attribute: attributes.name, value: attributeValues.value })
        .from(variantOptionValues)
        .innerJoin(attributeValues, eq(attributeValues.id, variantOptionValues.attributeValueId))
        .innerJoin(attributes, eq(attributes.id, attributeValues.attributeId))
        .where(inArray(variantOptionValues.variantId, variants.map((v) => v.id)))
        .orderBy(asc(attributes.sortOrder), asc(attributes.id))
        .all()
    : [];
  const tagRows = productIds.length
    ? db
        .select({ productId: productTags.productId, slug: tags.slug })
        .from(productTags)
        .innerJoin(tags, eq(tags.id, productTags.tagId))
        .where(inArray(productTags.productId, productIds))
        .orderBy(asc(tags.slug))
        .all()
    : [];

  const optionsOf = groupBy(options, (o) => o.variantId);
  const tagsOf = groupBy(tagRows, (t) => t.productId);
  const variantsOf = groupBy(variants, (v) => v.productId);
  const money = (p: number | null) => (p === null ? "" : paisaToRupees(p));

  const rows: Cell[][] = [[...PRODUCT_CSV_COLUMNS]];
  for (const { product: p, categorySlug, brandSlug } of productRows) {
    for (const v of variantsOf.get(p.id) ?? []) {
      const row: Record<ProductCsvColumn, Cell> = {
        sku: v.sku,
        product_slug: p.slug,
        name: p.name,
        category: categorySlug,
        brand: brandSlug ?? "",
        status: p.status,
        featured: yesNo(p.isFeatured),
        price: money(p.price),
        sale_price: money(p.salePrice),
        sale_starts: karachiDateTime(p.saleStartsAt),
        sale_ends: karachiDateTime(p.saleEndsAt),
        variant_price: money(v.price),
        variant_sale_price: money(v.salePrice),
        stock: v.stock,
        options: (optionsOf.get(v.id) ?? []).map((o) => `${o.attribute}: ${o.value}`).join(" | "),
        variant_active: yesNo(v.isActive),
        weight_grams: p.weightGrams ?? "",
        variant_weight_grams: v.weightGrams ?? "",
        gst_percent: p.gstPercent ?? "",
        cod_disabled: yesNo(p.codDisabled),
        tags: (tagsOf.get(p.id) ?? []).map((t) => t.slug).join(" | "),
        description_html: p.descriptionHtml,
        meta_title: p.metaTitle ?? "",
        meta_description: p.metaDescription ?? "",
      };
      rows.push(PRODUCT_CSV_COLUMNS.map((c) => row[c]));
    }
  }
  return toCsv(rows);
}

/** A ready-to-fill file: the header and two example rows (one product in two sizes). */
export function productCsvTemplate(): string {
  const example = (sku: string, size: string): Record<ProductCsvColumn, Cell> => ({
    sku,
    product_slug: "classic-fleece-tracksuit",
    name: "Classic Fleece Tracksuit",
    category: "mens-tracksuits",
    brand: "",
    status: "draft",
    featured: "no",
    price: 4999,
    sale_price: "",
    sale_starts: "",
    sale_ends: "",
    variant_price: "",
    variant_sale_price: "",
    stock: 10,
    options: `Size: ${size}`,
    variant_active: "yes",
    weight_grams: 600,
    variant_weight_grams: "",
    gst_percent: "",
    cod_disabled: "no",
    tags: "",
    description_html: "<p>Soft brushed fleece with a zip-up jacket.</p>",
    meta_title: "",
    meta_description: "",
  });
  return toCsv([
    [...PRODUCT_CSV_COLUMNS],
    PRODUCT_CSV_COLUMNS.map((c) => example("CFT-001-M", "M")[c]),
    PRODUCT_CSV_COLUMNS.map((c) => example("CFT-001-L", "L")[c]),
  ]);
}

function groupBy<T, K>(items: T[], key: (item: T) => K): Map<K, T[]> {
  const map = new Map<K, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = map.get(k);
    if (list) list.push(item);
    else map.set(k, [item]);
  }
  return map;
}

// ── Import: reading the file ────────────────────────────────────────────────

/** A problem with the whole file; the import stops and shows this message. */
export class ImportFileError extends Error {}

/** One data row. A column left out of the header is undefined; present columns are trimmed strings. */
interface SourceRow {
  line: number;
  sku: string;
  get(column: ProductCsvColumn): string | undefined;
}

/** Other spellings people use for a column. */
const HEADER_ALIASES: Record<string, ProductCsvColumn> = { slug: "product_slug", product: "name", product_name: "name" };

function readRows(text: string): SourceRow[] {
  let parsed: { line: number; cells: string[] }[];
  try {
    parsed = parseCsv(text);
  } catch (error) {
    if (error instanceof CsvError) throw new ImportFileError(`The file isn't valid CSV: ${error.message} (line ${error.line}).`);
    throw error;
  }
  const [header, ...data] = parsed;
  if (!header) throw new ImportFileError("The file is empty.");

  const known = new Set<string>(PRODUCT_CSV_COLUMNS);
  const index = new Map<ProductCsvColumn, number>();
  const unknown: string[] = [];
  header.cells.forEach((raw, i) => {
    const name = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (name === "") return;
    const column = known.has(name) ? (name as ProductCsvColumn) : HEADER_ALIASES[name];
    if (!column) {
      unknown.push(raw.trim());
      return;
    }
    if (index.has(column)) throw new ImportFileError(`The column ${column} appears twice in the header.`);
    index.set(column, i);
  });
  if (!index.has("sku")) throw new ImportFileError("The file has no sku column.");
  if (unknown.length) {
    throw new ImportFileError(`Unknown column${unknown.length > 1 ? "s" : ""}: ${unknown.slice(0, 5).join(", ")}. Use the column names from the template.`);
  }
  if (data.length === 0) throw new ImportFileError("The file has no product rows.");
  if (data.length > IMPORT_MAX_ROWS) {
    throw new ImportFileError(`The file has ${data.length.toLocaleString("en-US")} rows. Import up to ${IMPORT_MAX_ROWS.toLocaleString("en-US")} at a time.`);
  }

  return data.map(({ line, cells }) => {
    const get = (column: ProductCsvColumn) => {
      const i = index.get(column);
      if (i === undefined) return undefined;
      const v = (cells[i] ?? "").trim();
      // Our export adds an apostrophe before text that Excel could run as a formula.
      return /^'[=+\-@]/.test(v) ? v.slice(1) : v;
    };
    return { line, sku: get("sku") ?? "", get };
  });
}

// ── Import: lookups ─────────────────────────────────────────────────────────

/** Category, brand, tag and option lookups by URL name or name (any case). */
function loadLookups(db: DB) {
  const byKey = <T extends { id: number; slug: string; name: string }>(rows: T[]) => {
    const map = new Map<string, number>();
    for (const r of rows) map.set(r.name.trim().toLowerCase(), r.id);
    for (const r of rows) map.set(r.slug, r.id); // URL names win over names
    return map;
  };
  const attrRows = db
    .select({ attrId: attributes.id, attrName: attributes.name, attrSlug: attributes.slug, valueId: attributeValues.id, value: attributeValues.value, valueSlug: attributeValues.slug })
    .from(attributeValues)
    .innerJoin(attributes, eq(attributes.id, attributeValues.attributeId))
    .all();
  const options = new Map<string, Map<string, number>>();
  for (const r of attrRows) {
    for (const key of [r.attrName.trim().toLowerCase(), r.attrSlug]) {
      const values = options.get(key) ?? new Map<string, number>();
      values.set(r.value.trim().toLowerCase(), r.valueId);
      values.set(r.valueSlug, r.valueId);
      options.set(key, values);
    }
  }
  return {
    categories: byKey(db.select({ id: categories.id, slug: categories.slug, name: categories.name }).from(categories).all()),
    brands: byKey(db.select({ id: brands.id, slug: brands.slug, name: brands.name }).from(brands).all()),
    tags: byKey(db.select({ id: tags.id, slug: tags.slug, name: tags.name }).from(tags).all()),
    options,
  };
}
type Lookups = ReturnType<typeof loadLookups>;

/** The row's values, typed. undefined = column not in the file (keep); null = empty cell (clear). */
interface RowValues {
  name?: string;
  categoryId?: number;
  brandId?: number | null;
  status?: ProductStatus;
  isFeatured?: boolean;
  price?: number;
  salePrice?: number | null;
  saleStartsAt?: number | null;
  saleEndsAt?: number | null;
  weightGrams?: number | null;
  gstPercent?: number | null;
  codDisabled?: boolean;
  tagIds?: number[];
  descriptionHtml?: string;
  metaTitle?: string | null;
  metaDescription?: string | null;
  variantPrice?: number | null;
  variantSalePrice?: number | null;
  stock?: number;
  optionValueIds?: number[];
  variantActive?: boolean;
  variantWeightGrams?: number | null;
}

function readValues(row: SourceRow, lookups: Lookups): RowValues {
  const out: RowValues = {};
  const has = (c: ProductCsvColumn) => row.get(c) !== undefined;
  const val = (c: ProductCsvColumn) => row.get(c) ?? "";
  const lookup = (c: ProductCsvColumn, map: Map<string, number>, what: string, where: string) => {
    const raw = val(c);
    const id = map.get(raw.toLowerCase()) ?? map.get(slugify(raw));
    if (id === undefined) throw new RowError(`${what} '${raw}' doesn't exist. ${where}`);
    return id;
  };

  // Required product values: an empty cell keeps the current value.
  if (val("name")) out.name = val("name");
  if (val("category")) out.categoryId = lookup("category", lookups.categories, "Category", "Add it under Categories first, or use its URL name.");
  if (val("status")) {
    const s = val("status").toLowerCase();
    if (!(PRODUCT_STATUSES as readonly string[]).includes(s)) throw new RowError("status must be draft, published or hidden.");
    out.status = s as ProductStatus;
  }
  if (val("price")) out.price = parseMoney(val("price"), "price")!;
  if (val("stock")) out.stock = parseInteger(val("stock"), "stock", 0, 1_000_000)!;

  // Optional values: an empty cell clears them.
  if (has("brand")) out.brandId = val("brand") ? lookup("brand", lookups.brands, "Brand", "Add it under Brands first.") : null;
  if (has("featured")) out.isFeatured = parseBool(val("featured"), "featured") ?? false;
  if (has("sale_price")) out.salePrice = parseMoney(val("sale_price"), "sale_price");
  if (has("sale_starts")) out.saleStartsAt = parseDateTime(val("sale_starts"), "sale_starts", false);
  if (has("sale_ends")) out.saleEndsAt = parseDateTime(val("sale_ends"), "sale_ends", true);
  if (has("weight_grams")) out.weightGrams = parseInteger(val("weight_grams"), "weight_grams", 1, 100_000);
  if (has("gst_percent")) out.gstPercent = parseInteger(val("gst_percent"), "gst_percent", 0, 100);
  if (has("cod_disabled")) out.codDisabled = parseBool(val("cod_disabled"), "cod_disabled") ?? false;
  if (has("description_html")) out.descriptionHtml = val("description_html");
  if (has("meta_title")) out.metaTitle = val("meta_title") || null;
  if (has("meta_description")) out.metaDescription = val("meta_description") || null;
  if (has("tags")) {
    const names = val("tags").split(/[|;]/).map((t) => t.trim()).filter(Boolean);
    out.tagIds = [
      ...new Set(
        names.map((n) => {
          const id = lookups.tags.get(n.toLowerCase()) ?? lookups.tags.get(slugify(n));
          if (id === undefined) throw new RowError(`Tag '${n}' doesn't exist. Add it under Tags first.`);
          return id;
        }),
      ),
    ];
  }

  if (has("variant_price")) out.variantPrice = parseMoney(val("variant_price"), "variant_price");
  if (has("variant_sale_price")) out.variantSalePrice = parseMoney(val("variant_sale_price"), "variant_sale_price");
  if (has("variant_active")) out.variantActive = parseBool(val("variant_active"), "variant_active") ?? true;
  if (has("variant_weight_grams")) out.variantWeightGrams = parseInteger(val("variant_weight_grams"), "variant_weight_grams", 1, 100_000);
  if (has("options")) {
    const parts = val("options").split("|").map((p) => p.trim()).filter(Boolean);
    out.optionValueIds = parts.map((part) => {
      const colon = part.indexOf(":");
      if (colon < 1) throw new RowError(`Write options like "Size: M | Colour: Black" (got "${part}").`);
      const attr = part.slice(0, colon).trim();
      const value = part.slice(colon + 1).trim();
      const values = lookups.options.get(attr.toLowerCase()) ?? lookups.options.get(slugify(attr));
      if (!values) throw new RowError(`Option '${attr}' doesn't exist. Add it under Sizes & colours first.`);
      const id = values.get(value.toLowerCase()) ?? values.get(slugify(value));
      if (id === undefined) throw new RowError(`${attr} '${value}' doesn't exist. Add it under Sizes & colours first.`);
      return id;
    });
  }
  return out;
}

// ── Import: applying the rows ───────────────────────────────────────────────

export interface ImportResult {
  totalRows: number;
  created: number;
  updated: number;
  unchanged: number;
  errors: ImportRowError[];
}

type Outcome = "created" | "updated" | "unchanged";

const FIELD_COLUMNS: Record<string, string> = {
  name: "name",
  categoryId: "category",
  brandId: "brand",
  status: "status",
  isFeatured: "featured",
  price: "price",
  salePrice: "sale_price",
  saleStartsAt: "sale_starts",
  saleEndsAt: "sale_ends",
  weightGrams: "weight_grams",
  gstPercent: "gst_percent",
  codDisabled: "cod_disabled",
  descriptionHtml: "description_html",
  metaTitle: "meta_title",
  metaDescription: "meta_description",
  tagIds: "tags",
};
const VARIANT_FIELD_COLUMNS: Record<string, string> = {
  sku: "sku",
  price: "variant_price",
  salePrice: "variant_sale_price",
  weightGrams: "variant_weight_grams",
  optionValueIds: "options",
  isActive: "variant_active",
};

/** Turns a product-service error into one message per affected row. */
function errorsFor(error: unknown, rows: SourceRow[], variantRow: (i: number) => SourceRow | undefined): Map<SourceRow, string> | null {
  const out = new Map<SourceRow, string>();
  const push = (row: SourceRow, msg: string) => out.set(row, out.has(row) ? `${out.get(row)} ${msg}` : msg);
  if (error instanceof z.ZodError) {
    for (const issue of error.issues) {
      const [first, index, field] = issue.path;
      if (first === "variants" && typeof index === "number") {
        const column = VARIANT_FIELD_COLUMNS[String(field)] ?? "";
        push(variantRow(index) ?? rows[0]!, column ? `${column}: ${issue.message}.` : `${issue.message}.`);
      } else {
        const column = FIELD_COLUMNS[String(first)] ?? "";
        push(rows[0]!, column ? `${column}: ${issue.message}.` : `${issue.message}.`);
      }
    }
    return out;
  }
  if (error instanceof AppError) {
    const fields = Object.entries(error.fields ?? {});
    if (fields.length === 0) push(rows[0]!, error.message);
    for (const [key, messages] of fields) {
      const m = /^variants\.(\d+)/.exec(key);
      const row = (m ? variantRow(Number(m[1])) : undefined) ?? rows[0]!;
      for (const msg of messages) push(row, msg);
    }
    return out;
  }
  return null;
}

interface VariantDraft {
  id?: number;
  sku: string;
  price: number | null;
  salePrice: number | null;
  weightGrams: number | null;
  optionValueIds: number[];
  isActive: boolean;
}

const sameIds = (a: number[], b: number[]) => a.length === b.length && [...a].sort((x, y) => x - y).join() === [...b].sort((x, y) => x - y).join();

/** Sets each listed variant's stock to the file's number, logged as csv_import. Returns the SKUs that changed. */
function applyStock(db: DB, product: AdminProduct, targets: Map<string, number>, actor: Actor, importId: number | null): Set<string> {
  const changed = new Set<string>();
  db.transaction((tx) => {
    for (const v of product.variants) {
      const target = targets.get(v.sku);
      if (target === undefined || target === v.stock) continue;
      changeStock(tx, {
        variantId: v.id,
        delta: target - v.stock,
        reason: "csv_import",
        note: importId ? `CSV import #${importId}` : "CSV import",
        actorUserId: actor.id,
      });
      changed.add(v.sku);
    }
  });
  return changed;
}

function importNewProduct(db: DB, actor: Actor, rows: SourceRow[], values: Map<SourceRow, RowValues>, slug: string | null, importId: number | null) {
  const first = values.get(rows[0]!)!;
  const missing = (["name", "category", "price"] as const).filter((c) =>
    c === "name" ? !first.name : c === "category" ? !first.categoryId : !first.price,
  );
  if (missing.length) throw new RowError(`A new product needs ${missing.join(", ")}.`);
  const input = productInputSchema.parse({
    name: first.name,
    slug: slug ?? undefined,
    descriptionHtml: first.descriptionHtml,
    categoryId: first.categoryId,
    brandId: first.brandId,
    price: first.price,
    salePrice: first.salePrice,
    saleStartsAt: first.saleStartsAt,
    saleEndsAt: first.saleEndsAt,
    weightGrams: first.weightGrams,
    status: first.status ?? "draft",
    isFeatured: first.isFeatured,
    gstPercent: first.gstPercent,
    codDisabled: first.codDisabled,
    metaTitle: first.metaTitle,
    metaDescription: first.metaDescription,
    tagIds: first.tagIds,
    variants: rows.map((r) => {
      const v = values.get(r)!;
      return {
        sku: r.sku,
        price: v.variantPrice ?? null,
        salePrice: v.variantSalePrice ?? null,
        weightGrams: v.variantWeightGrams ?? null,
        optionValueIds: v.optionValueIds ?? [],
        isActive: v.variantActive ?? true,
      };
    }),
  });
  const product = createProduct(db, actor, input);
  applyStock(db, product, new Map(rows.flatMap((r) => (values.get(r)!.stock ? [[r.sku, values.get(r)!.stock!] as const] : []))), actor, importId);
  return new Map<SourceRow, Outcome>(rows.map((r) => [r, "created"]));
}

function importExistingProduct(db: DB, actor: Actor, productId: number, rows: SourceRow[], values: Map<SourceRow, RowValues>, importId: number | null) {
  const current = getProduct(db, productId);
  const first = values.get(rows[0]!)!;
  const update: Record<string, unknown> = {};
  const fields = ["name", "categoryId", "brandId", "status", "isFeatured", "price", "salePrice", "saleStartsAt", "saleEndsAt", "weightGrams", "gstPercent", "codDisabled", "metaTitle", "metaDescription"] as const;
  for (const f of fields) {
    const next = first[f];
    if (next !== undefined && next !== current[f]) update[f] = next;
  }
  if (first.descriptionHtml !== undefined && sanitizeRichText(first.descriptionHtml) !== current.descriptionHtml) {
    update.descriptionHtml = first.descriptionHtml;
  }
  if (first.tagIds !== undefined && !sameIds(first.tagIds, current.tags.map((t) => t.id))) update.tagIds = first.tagIds;
  const productChanged = Object.keys(update).length > 0;

  // Full variant list: every current variant (with the file's changes) plus new SKUs.
  const rowBySku = new Map(rows.map((r) => [r.sku, r]));
  const changedSkus = new Set<string>();
  const listRows: (SourceRow | undefined)[] = [];
  const variants: VariantDraft[] = current.variants.map((v) => {
    const row = rowBySku.get(v.sku);
    listRows.push(row);
    const f = row ? values.get(row)! : {};
    const next = {
      id: v.id,
      sku: v.sku,
      price: f.variantPrice !== undefined ? f.variantPrice : v.price,
      salePrice: f.variantSalePrice !== undefined ? f.variantSalePrice : v.salePrice,
      weightGrams: f.variantWeightGrams !== undefined ? f.variantWeightGrams : v.weightGrams,
      optionValueIds: f.optionValueIds ?? v.optionValueIds,
      isActive: f.variantActive ?? v.isActive,
    };
    if (
      next.price !== v.price ||
      next.salePrice !== v.salePrice ||
      next.weightGrams !== v.weightGrams ||
      next.isActive !== v.isActive ||
      !sameIds(next.optionValueIds, v.optionValueIds)
    ) {
      changedSkus.add(v.sku);
    }
    return next;
  });
  const existingSkus = new Set(current.variants.map((v) => v.sku));
  for (const row of rows) {
    if (existingSkus.has(row.sku)) continue;
    const f = values.get(row)!;
    listRows.push(row);
    variants.push({
      sku: row.sku,
      price: f.variantPrice ?? null,
      salePrice: f.variantSalePrice ?? null,
      weightGrams: f.variantWeightGrams ?? null,
      optionValueIds: f.optionValueIds ?? [],
      isActive: f.variantActive ?? true,
    });
    changedSkus.add(row.sku);
  }
  if (changedSkus.size) update.variants = variants;

  let product = current;
  if (Object.keys(update).length) {
    try {
      product = updateProduct(db, actor, productId, productUpdateSchema.parse(update));
    } catch (error) {
      throw Object.assign(error as Error, { variantRow: (i: number) => listRows[i] });
    }
  }
  const stockTargets = new Map(rows.flatMap((r) => (values.get(r)!.stock !== undefined ? [[r.sku, values.get(r)!.stock!] as const] : [])));
  const stockChanged = applyStock(db, product, stockTargets, actor, importId);

  return new Map<SourceRow, Outcome>(
    rows.map((r) => [
      r,
      !existingSkus.has(r.sku) ? "created" : productChanged || changedSkus.has(r.sku) || stockChanged.has(r.sku) ? "updated" : "unchanged",
    ]),
  );
}

/**
 * Applies a CSV file to the catalog. Each product (group of rows) is saved on its own: a
 * product with a bad row is skipped and reported, the others still import.
 */
export function runProductImport(db: DB, actor: Actor, text: string, importId: number | null = null): ImportResult {
  const rows = readRows(text);
  const lookups = loadLookups(db);
  const errors: ImportRowError[] = [];
  const fail = (row: SourceRow, message: string) => errors.push({ row: row.line, sku: row.sku, message });

  // Clean SKUs, no repeats within the file.
  const seen = new Map<string, number>();
  const valid: SourceRow[] = [];
  for (const row of rows) {
    if (!row.sku) {
      fail(row, "SKU is required.");
      continue;
    }
    const sku = skuSchema.safeParse(row.sku);
    if (!sku.success) {
      fail(row, `SKU: ${sku.error.issues[0]?.message ?? "not valid"}.`);
      continue;
    }
    const clean = { ...row, sku: sku.data };
    const prev = seen.get(clean.sku);
    if (prev !== undefined) {
      fail(clean, `This SKU is already on row ${prev}. Each SKU can appear once.`);
      continue;
    }
    seen.set(clean.sku, row.line);
    valid.push(clean);
  }

  // Which product each row belongs to: by SKU first, then by product_slug, else a new product.
  const owners = new Map<string, { productId: number; slug: string }>();
  for (let i = 0; i < valid.length; i += 500) {
    const chunk = valid.slice(i, i + 500).map((r) => r.sku);
    for (const r of db
      .select({ sku: productVariants.sku, productId: products.id, slug: products.slug })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(and(inArray(productVariants.sku, chunk), isNull(products.deletedAt)))
      .all()) {
      owners.set(r.sku, { productId: r.productId, slug: r.slug });
    }
  }
  const groups = new Map<string, { productId: number | null; slug: string | null; rows: SourceRow[] }>();
  for (const row of valid) {
    const rawSlug = row.get("product_slug");
    let slug: string | null = null;
    if (rawSlug) {
      const parsed = slugSchema.safeParse(rawSlug);
      if (!parsed.success) {
        fail(row, `product_slug: ${parsed.error.issues[0]?.message ?? "not valid"}.`);
        continue;
      }
      slug = parsed.data;
    }
    const owner = owners.get(row.sku);
    let key: string;
    let productId: number | null = null;
    if (owner) {
      if (slug && slug !== owner.slug) {
        fail(row, `SKU ${row.sku} belongs to product '${owner.slug}', but product_slug says '${slug}'.`);
        continue;
      }
      key = `id:${owner.productId}`;
      productId = owner.productId;
    } else if (slug) {
      const existing = db
        .select({ id: products.id })
        .from(products)
        .where(and(eq(products.slug, slug), isNull(products.deletedAt)))
        .get();
      productId = existing?.id ?? null;
      key = existing ? `id:${existing.id}` : `new:${slug}`;
    } else {
      const fromName = slugify(row.get("name") ?? "");
      if (!fromName) {
        fail(row, "Add a product_slug (or a name) so this new SKU can be put on a product.");
        continue;
      }
      key = `name:${fromName}`;
    }
    const group = groups.get(key) ?? { productId, slug, rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }

  let created = 0;
  let updated = 0;
  let unchanged = 0;
  for (const group of groups.values()) {
    const values = new Map<SourceRow, RowValues>();
    const rowErrors = new Map<SourceRow, string>();
    for (const row of group.rows) {
      try {
        values.set(row, readValues(row, lookups));
      } catch (error) {
        if (!(error instanceof RowError)) throw error;
        rowErrors.set(row, error.message);
      }
    }
    if (rowErrors.size === 0) {
      try {
        const outcomes =
          group.productId === null
            ? importNewProduct(db, actor, group.rows, values, group.slug, importId)
            : importExistingProduct(db, actor, group.productId, group.rows, values, importId);
        for (const outcome of outcomes.values()) {
          if (outcome === "created") created++;
          else if (outcome === "updated") updated++;
          else unchanged++;
        }
        continue;
      } catch (error) {
        if (error instanceof RowError) {
          rowErrors.set(group.rows[0]!, error.message);
        } else {
          const variantRow = (error as { variantRow?: (i: number) => SourceRow | undefined }).variantRow ?? ((i: number) => group.rows[i]);
          const mapped = errorsFor(error, group.rows, variantRow);
          if (!mapped) throw error;
          for (const [row, msg] of mapped) rowErrors.set(row, msg);
        }
      }
    }
    // A product is saved whole or not at all: its other rows are skipped too.
    const firstBad = group.rows.find((r) => rowErrors.has(r))!;
    for (const row of group.rows) {
      fail(row, rowErrors.get(row) ?? `Not imported because row ${firstBad.line} of the same product has a problem.`);
    }
  }

  errors.sort((a, b) => a.row - b.row);
  return { totalRows: rows.length, created, updated, unchanged, errors };
}

// ── Import jobs and history ─────────────────────────────────────────────────

export interface ImportJobPayload {
  importId: number;
}

function summary(row: typeof productImports.$inferSelect): ProductImportSummary {
  return {
    id: row.id,
    fileName: row.fileName,
    status: row.status,
    createdByName: row.createdByName,
    totalRows: row.totalRows,
    created: row.created,
    updated: row.updated,
    unchanged: row.unchanged,
    errorCount: row.errorCount,
    failureMessage: row.failureMessage,
    createdAt: row.createdAt,
    finishedAt: row.finishedAt,
  };
}

export function listProductImports(db: DB, limit = 10): ProductImportSummary[] {
  return db.select().from(productImports).orderBy(desc(productImports.createdAt), desc(productImports.id)).limit(limit).all().map(summary);
}

export function getProductImport(db: DB, id: number): ProductImportDetail {
  const row = db.select().from(productImports).where(eq(productImports.id, id)).get();
  if (!row) throw notFound("That import doesn't exist.");
  return { ...summary(row), errors: row.errors };
}

/** The error report as CSV: Row, SKU, Problem. */
export function importErrorsCsv(detail: ProductImportDetail): string {
  return toCsv([["Row", "SKU", "Problem"], ...detail.errors.map((e) => [e.row, e.sku, e.message])]);
}

export interface UploadedCsv {
  name: string;
  data: Uint8Array;
}

/** FR-A2.5: saves the uploaded file privately and queues the import. */
export async function startProductImport(db: DB, actor: Actor, file: UploadedCsv, meta: { ipAddress?: string | null } = {}, deps: ImportDeps = {}): Promise<ProductImportSummary> {
  const fileName = (file.name.split(/[\\/]/).pop() || "products.csv").slice(0, 120);
  if (!/\.csv$/i.test(fileName)) throw validationError({ file: ["Choose a .csv file. In Excel use File → Save As → CSV UTF-8."] });
  if (file.data.byteLength === 0) throw validationError({ file: ["The file is empty."] });
  if (file.data.byteLength > IMPORT_MAX_BYTES) throw validationError({ file: ["The file is larger than 5 MB. Split it into smaller files."] });

  const storage = deps.storage ?? getStorage();
  const queue = deps.queue ?? getQueue();
  const storageKey = `private/imports/${randomUUID()}.csv`;
  await storage.put(storageKey, file.data, { contentType: "text/csv" });
  const now = Date.now();
  const row = db
    .insert(productImports)
    .values({ fileName, storageKey, status: "pending", createdBy: actor.id, createdByName: actor.name, createdAt: now, updatedAt: now })
    .returning()
    .get();
  logActivity(db, actor, {
    action: "product.import_start",
    entityType: "product_import",
    entityId: String(row.id),
    meta: { fileName, bytes: file.data.byteLength },
    ipAddress: meta.ipAddress,
  });
  await queue.enqueue<ImportJobPayload>("products.import", { importId: row.id }, { maxAttempts: 3 });
  drainSoon();
  return summary(row);
}

/** The products.import job. Safe to run again: rows that already match change nothing. */
export async function processProductImportJob(db: DB, payload: ImportJobPayload, deps: ImportDeps = {}): Promise<void> {
  const row = db.select().from(productImports).where(eq(productImports.id, payload.importId)).get();
  if (!row || row.status === "done" || row.status === "failed") return;
  const now = Date.now();
  db.update(productImports).set({ status: "processing", startedAt: row.startedAt ?? now, updatedAt: now }).where(eq(productImports.id, row.id)).run();

  const finish = (values: Partial<typeof productImports.$inferInsert>) =>
    db
      .update(productImports)
      .set({ ...values, finishedAt: Date.now(), updatedAt: Date.now() })
      .where(eq(productImports.id, row.id))
      .run();

  if (!row.createdBy) {
    finish({ status: "failed", failureMessage: "The admin who uploaded this file no longer has an account. Upload it again." });
    return;
  }
  const data = await (deps.storage ?? getStorage()).get(row.storageKey);
  if (!data) {
    finish({ status: "failed", failureMessage: "The uploaded file is missing. Upload it again." });
    return;
  }
  const actor: Actor = { id: row.createdBy, name: row.createdByName };
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(data);
    const result = runProductImport(db, actor, text, row.id);
    finish({
      status: "done",
      totalRows: result.totalRows,
      created: result.created,
      updated: result.updated,
      unchanged: result.unchanged,
      errorCount: result.errors.length,
      errors: result.errors.slice(0, MAX_STORED_ERRORS),
    });
    logActivity(db, actor, {
      action: "product.import",
      entityType: "product_import",
      entityId: String(row.id),
      meta: { fileName: row.fileName, rows: result.totalRows, created: result.created, updated: result.updated, unchanged: result.unchanged, errors: result.errors.length },
    });
  } catch (error) {
    if (error instanceof ImportFileError) {
      finish({ status: "failed", failureMessage: error.message });
    } else if (error instanceof TypeError && /decode|encoding/i.test(error.message)) {
      finish({ status: "failed", failureMessage: "The file isn't UTF-8 text. In Excel use File → Save As → CSV UTF-8." });
    } else {
      console.error("[products.import] failed", error);
      finish({ status: "failed", failureMessage: "Something went wrong while importing. Please try again." });
    }
  }
}

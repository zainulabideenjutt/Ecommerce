import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { IMPORT_MAX_BYTES } from "@/shared/product-import";
import { REPORT_KINDS, reportQuerySchema } from "@/shared/reports";
import { requestIp, requireAdmin, requirePermission, type AdminEnv } from "../auth/middleware";
import { getDb } from "../db/client";
import { AppError, validationError } from "../lib/errors";
import { validate } from "../lib/validate";
import { logActivity } from "../services/activity-log";
import {
  exportProductsCsv,
  getProductImport,
  importErrorsCsv,
  listProductImports,
  productCsvTemplate,
  startProductImport,
} from "../services/product-csv";
import { exportReport, getReport, resolveRange } from "../services/reports";

// /api/admin reports (FR-A7.1) and product CSV import/export (FR-A2.5). Admin only:
// Staff never see reports (FR-A8.1); CSV import/export needs "Import / export CSV" (FR-A8.3). Mounted before the
// catalog routes so /products/export.csv isn't read as /products/:id.

const canImport = requirePermission("catalog.import");

function download(c: Context, filename: string, contentType: string, body: string | Uint8Array) {
  return c.body(body as never, 200, {
    "Content-Type": contentType,
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
}

const today = () => new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);

const importUploadLimit = bodyLimit({
  maxSize: IMPORT_MAX_BYTES + 64 * 1024,
  onError: () => {
    throw new AppError(413, "UPLOAD_TOO_LARGE", "The file is larger than 5 MB. Split it into smaller files.");
  },
});

const importIdParam = validate("param", z.object({ id: z.coerce.number().int().positive() }));

export const adminReportRoutes = new Hono<AdminEnv>()
  .get(
    "/reports/:report",
    requireAdmin,
    validate("param", z.object({ report: z.enum(REPORT_KINDS, "That report doesn't exist.") })),
    validate("query", reportQuerySchema),
    (c) => {
      const { report: kind } = c.req.valid("param");
      const query = c.req.valid("query");
      const db = getDb();
      const report = getReport(db, kind, resolveRange(query), query.groupBy);
      if (query.format === "json") return c.json(report, 200);
      const file = exportReport(report, query.format);
      logActivity(db, c.get("staff"), {
        action: "report.export",
        entityType: "report",
        entityId: kind,
        meta: { format: query.format, from: report.range.from, to: report.range.to },
        ipAddress: requestIp(c),
      });
      return download(c, file.filename, file.contentType, file.body);
    },
  )

  .get("/products/export.csv", canImport, (c) => {
    const db = getDb();
    const csv = exportProductsCsv(db);
    logActivity(db, c.get("staff"), { action: "product.export", entityType: "product", ipAddress: requestIp(c) });
    return download(c, `products-${today()}.csv`, "text/csv; charset=utf-8", csv);
  })
  .get("/products/import/template.csv", canImport, (c) =>
    download(c, "products-template.csv", "text/csv; charset=utf-8", productCsvTemplate()),
  )
  .get("/products/imports", canImport, (c) => c.json({ imports: listProductImports(getDb()) }, 200))
  .get("/products/imports/:id", canImport, importIdParam, (c) => c.json(getProductImport(getDb(), c.req.valid("param").id), 200))
  .get("/products/imports/:id/errors.csv", canImport, importIdParam, (c) => {
    const detail = getProductImport(getDb(), c.req.valid("param").id);
    return download(c, `import-${detail.id}-errors.csv`, "text/csv; charset=utf-8", importErrorsCsv(detail));
  })
  .post("/products/import", canImport, importUploadLimit, async (c) => {
    const body = await c.req.parseBody().catch(() => {
      throw validationError({ file: ["Choose a CSV file to upload."] });
    });
    const file = body.file;
    if (!file || typeof file === "string") throw validationError({ file: ["Choose a CSV file to upload."] });
    const started = await startProductImport(
      getDb(),
      c.get("staff"),
      { name: file.name || "products.csv", data: new Uint8Array(await file.arrayBuffer()) },
      { ipAddress: requestIp(c) },
    );
    return c.json(started, 202);
  });

import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import {
  attributeInputSchema,
  attributeUpdateSchema,
  attributeValueInputSchema,
  attributeValueOrderSchema,
  attributeValueUpdateSchema,
  brandInputSchema,
  brandUpdateSchema,
  categoryInputSchema,
  categoryReorderSchema,
  categoryUpdateSchema,
  productInputSchema,
  productListQuerySchema,
  productUpdateSchema,
  stockAdjustSchema,
  tagInputSchema,
  tagUpdateSchema,
} from "@/shared/catalog";
import { requestIp, requirePermission, type AdminEnv } from "../auth/middleware";
import { getDb } from "../db/client";
import { AppError, validationError } from "../lib/errors";
import { validate } from "../lib/validate";
import { UPLOAD_MAX_BYTES, UPLOAD_MAX_FILES } from "@/shared/images";
import { sizeGuideInputSchema, sizeGuideUpdateSchema } from "@/shared/size-guides";
import { logActivity } from "../services/activity-log";
import * as images from "../services/images";
import * as products from "../services/products";
import * as sizeGuides from "../services/size-guides";
import { setSettings } from "../services/settings";
import * as stock from "../services/stock";
import * as taxonomy from "../services/taxonomy";

// /api/admin catalog routes (FR-A2.1–A2.4, FR-A2.6). Mounted inside adminRoutes, so a
// signed-in Admin/Staff is already required. Staff may read; only Admin may change.
// FR-A8.3: catalog lists are readable by anyone who works with products or stock;
// each kind of change needs its own permission. Size guides use catalog.attributes.
const canRead = requirePermission(
  "catalog.products",
  "catalog.taxonomy",
  "catalog.attributes",
  "catalog.import",
  "inventory.view",
  "inventory.adjust",
  "orders.edit",
  "marketing.coupons",
  "marketing.storefront",
);
const canTaxonomy = requirePermission("catalog.taxonomy");
const canAttributes = requirePermission("catalog.attributes");
const canProducts = requirePermission("catalog.products");
const canStock = requirePermission("inventory.adjust", "catalog.products");
const canAdjust = requirePermission("inventory.adjust");
const idParam = validate("param", z.object({ id: z.coerce.number().int().positive() }));
const valueParam = validate(
  "param",
  z.object({ id: z.coerce.number().int().positive(), valueId: z.coerce.number().int().positive() }),
);

const uploadLimit = bodyLimit({
  maxSize: UPLOAD_MAX_BYTES * UPLOAD_MAX_FILES + 1024 * 1024,
  onError: () => {
    throw new AppError(413, "UPLOAD_TOO_LARGE", "These photos are too large to upload together. Try fewer at a time.");
  },
});

// Reads the "files" (or "file") fields of a multipart form.
async function readFiles(c: Context, field: "files" | "file"): Promise<images.UploadFile[]> {
  const body = await c.req.parseBody({ all: true }).catch(() => {
    throw validationError({ [field]: ["Choose a photo to upload."] });
  });
  const raw = body[field];
  const list = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).filter((v): v is File => typeof v !== "string");
  return Promise.all(
    list.map(async (f, index) => {
      const variants: Record<number, Uint8Array> = {};
      const prefix = field === "files" ? `variant_${index}_` : "variant_";
      for (const [key, val] of Object.entries(body)) {
        if (!key.startsWith(prefix)) continue;
        const width = Number(key.slice(prefix.length));
        const vFile = (Array.isArray(val) ? val[0] : val) as File | string | undefined;
        if (vFile && typeof vFile !== "string" && Number.isInteger(width) && width > 0) {
          variants[width] = new Uint8Array(await vFile.arrayBuffer());
        }
      }
      return {
        name: f.name || "photo",
        data: new Uint8Array(await f.arrayBuffer()),
        ...(Object.keys(variants).length > 0 ? { variants } : {}),
      };
    }),
  );
}

export const adminCatalogRoutes = new Hono<AdminEnv>()
  // Categories (one sub-level)
  .get("/categories", canRead, (c) => c.json({ categories: taxonomy.listCategoryTree(getDb()) }, 200))
  .post("/categories", canTaxonomy, validate("json", categoryInputSchema), (c) =>
    c.json(taxonomy.createCategory(getDb(), c.get("staff"), c.req.valid("json"), { ipAddress: requestIp(c) }), 201),
  )
  .patch("/categories/reorder", canTaxonomy, validate("json", categoryReorderSchema), (c) =>
    c.json({ categories: taxonomy.reorderCategories(getDb(), c.get("staff"), c.req.valid("json"), { ipAddress: requestIp(c) }) }, 200),
  )
  .patch("/categories/:id", canTaxonomy, idParam, validate("json", categoryUpdateSchema), (c) =>
    c.json(
      taxonomy.updateCategory(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }),
      200,
    ),
  )
  .post("/categories/:id/image", canTaxonomy, idParam, uploadLimit, async (c) => {
    const [file] = await readFiles(c, "file");
    if (!file) throw validationError({ file: ["Choose a photo to upload."] });
    await images.setCategoryImage(getDb(), c.get("staff"), c.req.valid("param").id, file, { ipAddress: requestIp(c) });
    return c.json({ status: "processing" as const }, 202);
  })
  .delete("/categories/:id/image", canTaxonomy, idParam, async (c) => {
    await images.removeCategoryImage(getDb(), c.get("staff"), c.req.valid("param").id, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  })
  .delete("/categories/:id", canTaxonomy, idParam, (c) => {
    taxonomy.deleteCategory(getDb(), c.get("staff"), c.req.valid("param").id, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  })

  // Brands
  .get("/brands", canRead, (c) => c.json({ brands: taxonomy.listBrands(getDb()) }, 200))
  .post("/brands", canTaxonomy, validate("json", brandInputSchema), (c) =>
    c.json(taxonomy.createBrand(getDb(), c.get("staff"), c.req.valid("json"), { ipAddress: requestIp(c) }), 201),
  )
  .patch("/brands/:id", canTaxonomy, idParam, validate("json", brandUpdateSchema), (c) =>
    c.json(taxonomy.updateBrand(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }), 200),
  )
  .post("/brands/:id/logo", canTaxonomy, idParam, uploadLimit, async (c) => {
    const [file] = await readFiles(c, "file");
    if (!file) throw validationError({ file: ["Choose a logo to upload."] });
    await images.setBrandLogo(getDb(), c.get("staff"), c.req.valid("param").id, file, { ipAddress: requestIp(c) });
    return c.json({ status: "processing" as const }, 202);
  })
  .delete("/brands/:id/logo", canTaxonomy, idParam, async (c) => {
    await images.removeBrandLogo(getDb(), c.get("staff"), c.req.valid("param").id, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  })
  .delete("/brands/:id", canTaxonomy, idParam, (c) => {
    taxonomy.deleteBrand(getDb(), c.get("staff"), c.req.valid("param").id, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  })

  // Size guides (FR-A2.7)
  .get("/size-guides", canRead, (c) => c.json({ sizeGuides: sizeGuides.listSizeGuides(getDb()) }, 200))
  .get("/size-guides/:id", canRead, idParam, (c) => c.json(sizeGuides.getSizeGuide(getDb(), c.req.valid("param").id), 200))
  .post("/size-guides", canAttributes, validate("json", sizeGuideInputSchema), (c) =>
    c.json(sizeGuides.createSizeGuide(getDb(), c.get("staff"), c.req.valid("json"), { ipAddress: requestIp(c) }), 201),
  )
  .patch("/size-guides/:id", canAttributes, idParam, validate("json", sizeGuideUpdateSchema), (c) =>
    c.json(
      sizeGuides.updateSizeGuide(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }),
      200,
    ),
  )
  .post("/size-guides/:id/image", canAttributes, idParam, uploadLimit, async (c) => {
    const [file] = await readFiles(c, "file");
    if (!file) throw validationError({ file: ["Choose a picture to upload."] });
    await images.setSizeGuideImage(getDb(), c.get("staff"), c.req.valid("param").id, file, { ipAddress: requestIp(c) });
    return c.json({ status: "processing" as const }, 202);
  })
  .delete("/size-guides/:id/image", canAttributes, idParam, async (c) => {
    await images.removeSizeGuideImage(getDb(), c.get("staff"), c.req.valid("param").id, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  })
  .delete("/size-guides/:id", canAttributes, idParam, async (c) => {
    await sizeGuides.deleteSizeGuide(getDb(), c.get("staff"), c.req.valid("param").id, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  })

  // Tags
  .get("/tags", canRead, (c) => c.json({ tags: taxonomy.listTags(getDb()) }, 200))
  .post("/tags", canAttributes, validate("json", tagInputSchema), (c) =>
    c.json(taxonomy.createTag(getDb(), c.get("staff"), c.req.valid("json"), { ipAddress: requestIp(c) }), 201),
  )
  .patch("/tags/:id", canAttributes, idParam, validate("json", tagUpdateSchema), (c) =>
    c.json(taxonomy.updateTag(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }), 200),
  )
  .delete("/tags/:id", canAttributes, idParam, (c) => {
    taxonomy.deleteTag(getDb(), c.get("staff"), c.req.valid("param").id, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  })

  // Attributes (Size, Colour, …) and their values
  .get("/attributes", canRead, (c) => c.json({ attributes: taxonomy.listAttributes(getDb()) }, 200))
  .post("/attributes", canAttributes, validate("json", attributeInputSchema), (c) =>
    c.json(taxonomy.createAttribute(getDb(), c.get("staff"), c.req.valid("json"), { ipAddress: requestIp(c) }), 201),
  )
  .patch("/attributes/:id", canAttributes, idParam, validate("json", attributeUpdateSchema), (c) =>
    c.json(
      taxonomy.updateAttribute(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }),
      200,
    ),
  )
  .delete("/attributes/:id", canAttributes, idParam, (c) => {
    taxonomy.deleteAttribute(getDb(), c.get("staff"), c.req.valid("param").id, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  })
  .post("/attributes/:id/values", canAttributes, idParam, validate("json", attributeValueInputSchema), (c) =>
    c.json(
      taxonomy.createAttributeValue(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }),
      201,
    ),
  )
  .patch("/attributes/:id/values-order", canAttributes, idParam, validate("json", attributeValueOrderSchema), (c) =>
    c.json(
      taxonomy.reorderAttributeValues(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json").ids, { ipAddress: requestIp(c) }),
      200,
    ),
  )
  .patch("/attributes/:id/values/:valueId", canAttributes, valueParam, validate("json", attributeValueUpdateSchema), (c) => {
    const { id, valueId } = c.req.valid("param");
    return c.json(
      taxonomy.updateAttributeValue(getDb(), c.get("staff"), id, valueId, c.req.valid("json"), { ipAddress: requestIp(c) }),
      200,
    );
  })
  .delete("/attributes/:id/values/:valueId", canAttributes, valueParam, (c) => {
    const { id, valueId } = c.req.valid("param");
    taxonomy.deleteAttributeValue(getDb(), c.get("staff"), id, valueId, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  })

  // Products and variants
  .get("/products", canRead, validate("query", productListQuerySchema), (c) =>
    c.json(products.listProducts(getDb(), c.req.valid("query")), 200),
  )
  .post("/products", canProducts, validate("json", productInputSchema), (c) =>
    c.json(products.createProduct(getDb(), c.get("staff"), c.req.valid("json"), { ipAddress: requestIp(c) }), 201),
  )
  .get("/products/:id", canRead, idParam, (c) => c.json(products.getProduct(getDb(), c.req.valid("param").id), 200))
  .patch("/products/:id", canProducts, idParam, validate("json", productUpdateSchema), (c) =>
    c.json(
      products.updateProduct(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }),
      200,
    ),
  )
  .delete("/products/:id", canProducts, idParam, (c) => {
    products.deleteProduct(getDb(), c.get("staff"), c.req.valid("param").id, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  })
  .post("/products/:id/duplicate", canProducts, idParam, async (c) => {
    const db = getDb();
    const from = c.req.valid("param").id;
    const copy = products.duplicateProduct(db, c.get("staff"), from, { ipAddress: requestIp(c) });
    await images.copyProductImages(db, from, copy.id);
    return c.json(products.getProduct(db, copy.id), 201);
  })

  // Photos (WebP sizes are made by the image.process job)
  .get("/products/:id/images", canRead, idParam, (c) =>
    c.json({ images: images.listProductImages(getDb(), c.req.valid("param").id) }, 200),
  )
  .post("/products/:id/images", canProducts, idParam, uploadLimit, async (c) => {
    const files = await readFiles(c, "files");
    const list = await images.addProductImages(getDb(), c.get("staff"), c.req.valid("param").id, files, { ipAddress: requestIp(c) });
    return c.json({ images: list }, 201);
  })
  .patch(
    "/products/:id/images/order",
    canProducts,
    idParam,
    validate("json", z.object({ ids: z.array(z.number().int().positive()).max(50) })),
    (c) =>
      c.json(
        { images: images.reorderProductImages(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json").ids, { ipAddress: requestIp(c) }) },
        200,
      ),
  )
  .delete("/product-images/:id", canProducts, idParam, async (c) => {
    await images.deleteProductImage(getDb(), c.get("staff"), c.req.valid("param").id, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  })

  // Stock (every change is logged in stock_movements)
  .patch("/variants/:id/stock", canStock, idParam, validate("json", stockAdjustSchema), (c) =>
    c.json(stock.adjustStock(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }), 200),
  )
  .get("/variants/:id/stock-movements", canRead, idParam, (c) =>
    c.json({ movements: stock.listStockMovements(getDb(), c.req.valid("param").id) }, 200),
  )
  .get("/inventory/low-stock", canRead, (c) => c.json(stock.listLowStock(getDb()), 200))
  // FR-A2.4: the admin sets the low-stock threshold.
  .patch(
    "/inventory/threshold",
    canAdjust,
    validate("json", z.object({ threshold: z.number().int().min(0, "Use 0 or more").max(10000) })),
    (c) => {
      const db = getDb();
      const { threshold } = c.req.valid("json");
      setSettings(db, { "inventory.low_stock_threshold": threshold }, { updatedBy: c.get("staff").id });
      logActivity(db, c.get("staff"), { action: "inventory.threshold", meta: { threshold }, ipAddress: requestIp(c) });
      return c.json(stock.listLowStock(db), 200);
    },
  );

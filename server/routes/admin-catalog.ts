import { Hono } from "hono";
import { z } from "zod";
import {
  attributeInputSchema,
  attributeUpdateSchema,
  attributeValueInputSchema,
  attributeValueUpdateSchema,
  brandInputSchema,
  brandUpdateSchema,
  categoryInputSchema,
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
import { validate } from "../lib/validate";
import * as products from "../services/products";
import * as stock from "../services/stock";
import * as taxonomy from "../services/taxonomy";

// /api/admin catalog routes (FR-A2.1–A2.4, FR-A2.6). Mounted inside adminRoutes, so a
// signed-in Admin/Staff is already required. Staff may read; only Admin may change.
const canRead = requirePermission("catalog", "read");
const canEdit = requirePermission("catalog", "update");
const idParam = validate("param", z.object({ id: z.coerce.number().int().positive() }));
const valueParam = validate(
  "param",
  z.object({ id: z.coerce.number().int().positive(), valueId: z.coerce.number().int().positive() }),
);

export const adminCatalogRoutes = new Hono<AdminEnv>()
  // Categories (one sub-level)
  .get("/categories", canRead, (c) => c.json({ categories: taxonomy.listCategoryTree(getDb()) }, 200))
  .post("/categories", canEdit, validate("json", categoryInputSchema), (c) =>
    c.json(taxonomy.createCategory(getDb(), c.get("staff"), c.req.valid("json"), { ipAddress: requestIp(c) }), 201),
  )
  .patch("/categories/:id", canEdit, idParam, validate("json", categoryUpdateSchema), (c) =>
    c.json(
      taxonomy.updateCategory(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }),
      200,
    ),
  )
  .delete("/categories/:id", canEdit, idParam, (c) => {
    taxonomy.deleteCategory(getDb(), c.get("staff"), c.req.valid("param").id, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  })

  // Brands
  .get("/brands", canRead, (c) => c.json({ brands: taxonomy.listBrands(getDb()) }, 200))
  .post("/brands", canEdit, validate("json", brandInputSchema), (c) =>
    c.json(taxonomy.createBrand(getDb(), c.get("staff"), c.req.valid("json"), { ipAddress: requestIp(c) }), 201),
  )
  .patch("/brands/:id", canEdit, idParam, validate("json", brandUpdateSchema), (c) =>
    c.json(taxonomy.updateBrand(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }), 200),
  )
  .delete("/brands/:id", canEdit, idParam, (c) => {
    taxonomy.deleteBrand(getDb(), c.get("staff"), c.req.valid("param").id, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  })

  // Tags
  .get("/tags", canRead, (c) => c.json({ tags: taxonomy.listTags(getDb()) }, 200))
  .post("/tags", canEdit, validate("json", tagInputSchema), (c) =>
    c.json(taxonomy.createTag(getDb(), c.get("staff"), c.req.valid("json"), { ipAddress: requestIp(c) }), 201),
  )
  .patch("/tags/:id", canEdit, idParam, validate("json", tagUpdateSchema), (c) =>
    c.json(taxonomy.updateTag(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }), 200),
  )
  .delete("/tags/:id", canEdit, idParam, (c) => {
    taxonomy.deleteTag(getDb(), c.get("staff"), c.req.valid("param").id, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  })

  // Attributes (Size, Colour, …) and their values
  .get("/attributes", canRead, (c) => c.json({ attributes: taxonomy.listAttributes(getDb()) }, 200))
  .post("/attributes", canEdit, validate("json", attributeInputSchema), (c) =>
    c.json(taxonomy.createAttribute(getDb(), c.get("staff"), c.req.valid("json"), { ipAddress: requestIp(c) }), 201),
  )
  .patch("/attributes/:id", canEdit, idParam, validate("json", attributeUpdateSchema), (c) =>
    c.json(
      taxonomy.updateAttribute(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }),
      200,
    ),
  )
  .delete("/attributes/:id", canEdit, idParam, (c) => {
    taxonomy.deleteAttribute(getDb(), c.get("staff"), c.req.valid("param").id, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  })
  .post("/attributes/:id/values", canEdit, idParam, validate("json", attributeValueInputSchema), (c) =>
    c.json(
      taxonomy.createAttributeValue(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }),
      201,
    ),
  )
  .patch("/attributes/:id/values/:valueId", canEdit, valueParam, validate("json", attributeValueUpdateSchema), (c) => {
    const { id, valueId } = c.req.valid("param");
    return c.json(
      taxonomy.updateAttributeValue(getDb(), c.get("staff"), id, valueId, c.req.valid("json"), { ipAddress: requestIp(c) }),
      200,
    );
  })
  .delete("/attributes/:id/values/:valueId", canEdit, valueParam, (c) => {
    const { id, valueId } = c.req.valid("param");
    taxonomy.deleteAttributeValue(getDb(), c.get("staff"), id, valueId, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  })

  // Products and variants
  .get("/products", canRead, validate("query", productListQuerySchema), (c) =>
    c.json(products.listProducts(getDb(), c.req.valid("query")), 200),
  )
  .post("/products", canEdit, validate("json", productInputSchema), (c) =>
    c.json(products.createProduct(getDb(), c.get("staff"), c.req.valid("json"), { ipAddress: requestIp(c) }), 201),
  )
  .get("/products/:id", canRead, idParam, (c) => c.json(products.getProduct(getDb(), c.req.valid("param").id), 200))
  .patch("/products/:id", canEdit, idParam, validate("json", productUpdateSchema), (c) =>
    c.json(
      products.updateProduct(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }),
      200,
    ),
  )
  .delete("/products/:id", canEdit, idParam, (c) => {
    products.deleteProduct(getDb(), c.get("staff"), c.req.valid("param").id, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  })
  .post("/products/:id/duplicate", canEdit, idParam, (c) =>
    c.json(products.duplicateProduct(getDb(), c.get("staff"), c.req.valid("param").id, { ipAddress: requestIp(c) }), 201),
  )

  // Stock (every change is logged in stock_movements)
  .patch("/variants/:id/stock", canEdit, idParam, validate("json", stockAdjustSchema), (c) =>
    c.json(stock.adjustStock(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }), 200),
  )
  .get("/variants/:id/stock-movements", canRead, idParam, (c) =>
    c.json({ movements: stock.listStockMovements(getDb(), c.req.valid("param").id) }, 200),
  )
  .get("/inventory/low-stock", canRead, (c) => c.json(stock.listLowStock(getDb()), 200));

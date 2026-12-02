CREATE VIRTUAL TABLE IF NOT EXISTS products_fts USING fts5(
  name,
  sku,
  category,
  brand,
  tags,
  tokenize = 'unicode61 remove_diacritics 2'
);
--> statement-breakpoint
DELETE FROM products_fts;
--> statement-breakpoint
INSERT INTO products_fts (rowid, name, sku, category, brand, tags)
SELECT
  p.id,
  p.name,
  COALESCE((
    SELECT group_concat(pv.sku, ' ')
    FROM product_variants pv
    WHERE pv.product_id = p.id AND pv.is_active = 1
  ), ''),
  CASE
    WHEN parent.name IS NOT NULL AND parent.name != '' THEN c.name || ' ' || parent.name
    ELSE c.name
  END,
  COALESCE(b.name, ''),
  COALESCE((
    SELECT group_concat(t.name, ' ')
    FROM product_tags pt
    INNER JOIN tags t ON t.id = pt.tag_id
    WHERE pt.product_id = p.id
  ), '')
FROM products p
INNER JOIN categories c ON c.id = p.category_id AND c.is_active = 1
LEFT JOIN categories parent ON parent.id = c.parent_id
LEFT JOIN brands b ON b.id = p.brand_id
WHERE p.status = 'published'
  AND p.deleted_at IS NULL
  AND (parent.id IS NULL OR parent.is_active = 1);

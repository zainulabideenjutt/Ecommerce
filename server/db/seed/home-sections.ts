import { rowsChanged, type DB } from "../client";
import { homeSections } from "../schema";
import type { HomeSectionKey } from "@/shared/storefront";

// Default home page sections (FR-1.2, FR-A5.2). Admin can rename, reorder, hide,
// or adjust the item limit from /admin/home-sections.
const DEFAULTS: Array<{ key: HomeSectionKey; title: string; itemLimit: number; sortOrder: number }> = [
  { key: "category_tiles", title: "Shop by category", itemLimit: 8, sortOrder: 0 },
  { key: "featured", title: "Featured tracksuits", itemLimit: 8, sortOrder: 1 },
  { key: "new_arrivals", title: "New arrivals", itemLimit: 8, sortOrder: 2 },
  { key: "on_sale", title: "On sale", itemLimit: 8, sortOrder: 3 },
];

export function seedHomeSections(db: DB, now = Date.now()): string {
  const result = db
    .insert(homeSections)
    .values(
      DEFAULTS.map((row) => ({
        ...row,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      })),
    )
    .onConflictDoNothing()
    .run();
  const count = rowsChanged(result);
  return count ? `${count} created` : "already present";
}

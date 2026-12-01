import { eq } from "drizzle-orm";
import type { DB } from "../client";
import { attributes, attributeValues } from "../schema";

// Size and Colour, the two variant options the store starts with (FR-4.3). An attribute
// is created only if its slug is missing; the admin can edit or add values afterwards.
const DEFAULTS = [
  { name: "Size", slug: "size", kind: "size" as const, values: [["S"], ["M"], ["L"], ["XL"], ["XXL"]] },
  {
    name: "Colour",
    slug: "colour",
    kind: "color" as const,
    values: [["Black", "#111111"], ["White", "#FFFFFF"], ["Grey", "#8A8A8A"], ["Navy", "#1F2A44"]],
  },
];

export function seedAttributes(db: DB, now = Date.now()): string {
  let created = 0;
  db.transaction((tx) => {
    DEFAULTS.forEach((def, i) => {
      if (tx.select({ id: attributes.id }).from(attributes).where(eq(attributes.slug, def.slug)).get()) return;
      const attr = tx
        .insert(attributes)
        .values({ name: def.name, slug: def.slug, kind: def.kind, sortOrder: i, createdAt: now, updatedAt: now })
        .returning({ id: attributes.id })
        .get();
      tx.insert(attributeValues)
        .values(
          def.values.map(([value, colorHex], sortOrder) => ({
            attributeId: attr.id,
            value: value!,
            slug: value!.toLowerCase(),
            colorHex: colorHex ?? null,
            sortOrder,
            createdAt: now,
            updatedAt: now,
          })),
        )
        .run();
      created++;
    });
  });
  return created ? `${created} created` : "already present";
}

import { and, eq, ne, type SQL } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import { slugify } from "@/shared/slug";
import type { Conn } from "../db/client";
import { AppError, conflict } from "../lib/errors";

type SlugTable = SQLiteTable & { id: SQLiteColumn; slug: SQLiteColumn };

interface SlugOptions {
  /** Slug typed by the admin; must be free as-is. */
  explicit?: string;
  /** Used to build a slug when none is given. */
  name: string;
  /** Row being edited (its own slug doesn't count as taken). */
  excludeId?: number;
  /** Extra condition, e.g. same attribute for attribute values. */
  scope?: SQL;
  reserved?: ReadonlySet<string>;
  /** Field name for error messages. */
  field?: string;
  fallback?: string;
}

function isTaken(conn: Conn, table: SlugTable, slug: string, excludeId?: number, scope?: SQL): boolean {
  const row = conn
    .select({ id: table.id })
    .from(table as SQLiteTable)
    .where(and(eq(table.slug, slug), excludeId ? ne(table.id, excludeId) : undefined, scope))
    .get();
  return row !== undefined;
}

/**
 * Picks the slug for a row. An explicit slug must be free (409 SLUG_TAKEN) and not reserved
 * (422 RESERVED_SLUG). Otherwise it is built from the name and made unique with -2, -3, ….
 */
export function resolveSlug(conn: Conn, table: SlugTable, opts: SlugOptions): string {
  const field = opts.field ?? "slug";
  if (opts.explicit) {
    if (opts.reserved?.has(opts.explicit)) {
      const msg = `"${opts.explicit}" is used by the website itself. Please choose another URL name.`;
      throw new AppError(422, "RESERVED_SLUG", msg, { [field]: [msg] });
    }
    if (isTaken(conn, table, opts.explicit, opts.excludeId, opts.scope)) {
      const msg = "This URL name is already in use.";
      throw conflict("SLUG_TAKEN", msg, { [field]: [msg] });
    }
    return opts.explicit;
  }
  const base = slugify(opts.name, 72) || opts.fallback || "item";
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? base : `${base}-${n}`;
    if (opts.reserved?.has(candidate)) continue;
    if (!isTaken(conn, table, candidate, opts.excludeId, opts.scope)) return candidate;
  }
}

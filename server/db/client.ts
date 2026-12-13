/// <reference types="vite/client" />
import { drizzle } from "drizzle-orm/durable-sqlite";
import { migrate } from "drizzle-orm/durable-sqlite/migrator";
import { authRelations } from "./schema/auth";

const rawMigrations = import.meta.glob("./migrations/*/migration.sql", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const bundledMigrations: Record<string, string> = Object.fromEntries(
  Object.entries(rawMigrations).map(([filePath, sqlText]) => {
    const tag = filePath.replace(/^\.\/migrations\//, "").replace(/\/migration\.sql$/, "");
    // DO SQLite runs migrations inside transactionSync(), where PRAGMA foreign_keys=OFF is a no-op;
    // defer_foreign_keys defers FK enforcement until commit.
    const sanitized = sqlText
      .replace(/PRAGMA\s+foreign_keys\s*=\s*OFF\s*;?/gi, "PRAGMA defer_foreign_keys=ON;")
      .replace(/PRAGMA\s+foreign_keys\s*=\s*ON\s*;?/gi, "PRAGMA defer_foreign_keys=OFF;");
    return [tag, sanitized];
  }),
);

export type DurableStorage = Parameters<typeof drizzle>[0];

/** Opens a Drizzle database backed by a Durable Object's SQLite storage. */
export function openDurableDatabase(storage: DurableStorage) {
  return drizzle(storage, { relations: authRelations });
}

export type DB = ReturnType<typeof openDurableDatabase>;
/** A transaction handle (db.transaction((tx) => …), synchronous with Durable Object SQLite). */
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
/** Either the database or an open transaction. */
export type Conn = DB | Tx;

/** Normalizes row-write counts across better-sqlite3 (.changes) and Durable Object SQLite (.rowsWritten). */
export function rowsChanged(result: { changes?: number; rowsWritten?: number }): number {
  return Number(result.changes ?? result.rowsWritten ?? 0);
}

/** Splits large ID arrays so SQLite queries stay well under DO SQLite's 100 bound-parameter limit. */
export function chunk<T>(items: readonly T[], size = 50): T[][] {
  if (items.length === 0) return [];
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

const utf8Encoder = new TextEncoder();

/** Trims a string to at most `maxBytes` UTF-8 bytes without splitting surrogate pairs or trailing backslashes. */
export function clampLikeTerm(raw: string, maxBytes = 46): string {
  let out = "";
  let used = 0;
  for (const ch of raw) {
    const len = utf8Encoder.encode(ch).length;
    if (used + len > maxBytes) break;
    out += ch;
    used += len;
  }
  // Never leave an odd number of trailing backslashes when used with ESCAPE '\'.
  const match = /\\+$/.exec(out);
  if (match && match[0].length % 2 === 1) {
    out = out.slice(0, -1);
  }
  return out;
}

/** Builds a LIKE pattern guaranteed <= 50 UTF-8 bytes for DO SQLite (`ESCAPE '\'`). */
export function likePattern(raw: string, mode: "contains" | "prefix" = "contains", escapeSpecials = true): string {
  const cleaned = escapeSpecials ? raw.replace(/[\\%_]/g, (c) => `\\${c}`) : raw;
  const maxBodyBytes = mode === "contains" ? 48 : 49;
  const body = clampLikeTerm(cleaned, maxBodyBytes);
  return mode === "contains" ? `%${body}%` : `${body}%`;
}

/** Applies all pending bundled drizzle-kit migrations inside DO SQLite. */
export function runMigrations(db: DB): void {
  migrate(db, { migrations: bundledMigrations });
}

let instance: DB | undefined;

/** The app-wide database connection (initialized in StoreDO). */
export function getDb(): DB {
  if (!instance) {
    throw new Error("Database has not been initialized. Ensure StoreDO sets the active DB instance.");
  }
  return instance;
}

/** Sets or replaces the app-wide database connection. */
export function setDb(db: DB | undefined): void {
  instance = db;
}

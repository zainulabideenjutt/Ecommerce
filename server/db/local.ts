import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import type { DB } from "./client";
import { authRelations } from "./schema/auth";

export const MIGRATIONS_FOLDER = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "migrations",
);

/**
 * Node-only SQLite driver for Vitest, CLI scripts (`db:migrate`, `db:seed`), and Better Auth schema generation.
 * Never import this module from `worker/`, `app/`, or runtime `server/services/` so Cloudflare Workers bundles
 * never pull the native `better-sqlite3` package.
 */
export function openDatabase(file: string) {
  if (file !== ":memory:") mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("synchronous = NORMAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  const db = drizzle({ client: sqlite, relations: authRelations });

  // Transactions start with BEGIN IMMEDIATE (the write lock) unless a caller asks otherwise,
  // matching the pre-DO behavior so concurrent local connections wait instead of failing with SQLITE_BUSY.
  const transaction = db.transaction.bind(db);
  db.transaction = ((fn, config) =>
    transaction(fn, { behavior: "immediate", ...config })) as typeof db.transaction;
  return db;
}

export type LocalDB = ReturnType<typeof openDatabase>;

/** Applies pending drizzle-kit migrations with foreign keys deferred across table rebuilds. */
export function runMigrations(db: LocalDB | DB, migrationsFolder = MIGRATIONS_FOLDER): void {
  const sqlite = (db as unknown as { $client: Database.Database }).$client;
  sqlite.pragma("foreign_keys = OFF");
  try {
    migrate(db as unknown as LocalDB, { migrationsFolder });
  } finally {
    sqlite.pragma("foreign_keys = ON");
  }
}

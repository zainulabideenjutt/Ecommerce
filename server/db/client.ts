import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { env } from "../lib/env";
import { authRelations } from "./schema/auth";

export const MIGRATIONS_FOLDER = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "migrations",
);

/** Opens a SQLite database with the pragmas this app relies on. */
export function openDatabase(file: string) {
  if (file !== ":memory:") mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("synchronous = NORMAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  const db = drizzle({ client: sqlite, relations: authRelations });

  // Transactions start with BEGIN IMMEDIATE (the write lock) unless a caller asks otherwise.
  // The web server and the job worker each hold their own connection. A deferred transaction
  // that reads and then writes can't wait for the other connection: SQLite fails it at once
  // with SQLITE_BUSY(_SNAPSHOT) and busy_timeout never applies. Taking the lock up front makes
  // a second writer wait its turn instead.
  const transaction = db.transaction.bind(db);
  db.transaction = ((fn, config) =>
    transaction(fn, { behavior: "immediate", ...config })) as typeof db.transaction;
  return db;
}

export type DB = ReturnType<typeof openDatabase>;
/** A transaction handle (db.transaction((tx) => …), synchronous with better-sqlite3). */
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
/** Either the database or an open transaction. */
export type Conn = DB | Tx;

/**
 * Applies all pending drizzle-kit migrations.
 * Foreign keys are off while they run: drizzle-kit rebuilds a table to change its constraints,
 * and its own `PRAGMA foreign_keys=OFF` does nothing inside the migrator's transaction, so
 * dropping the old table would cascade-delete every row that points at it.
 */
export function runMigrations(db: DB, migrationsFolder = MIGRATIONS_FOLDER): void {
  const sqlite = db.$client;
  sqlite.pragma("foreign_keys = OFF");
  try {
    migrate(db, { migrationsFolder });
  } finally {
    sqlite.pragma("foreign_keys = ON");
  }
}

let instance: DB | undefined;

/** The app-wide database connection (lazy). */
export function getDb(): DB {
  instance ??= openDatabase(env().databasePath);
  return instance;
}

/** Test helper: replace the app-wide connection. */
export function setDb(db: DB | undefined): void {
  instance = db;
}

import "dotenv/config";
import { openDatabase, runMigrations } from "../server/db/client";
import { env } from "../server/lib/env";

// Applies pending migrations to DATABASE_PATH (default DATA_DIR/store.db).
const { databasePath } = env();
runMigrations(openDatabase(databasePath));
console.log(`[migrate] database is up to date: ${databasePath}`);

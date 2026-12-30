import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { DB } from "@/server/db/client";
import { openDatabase, runMigrations, type LocalDB } from "@/server/db/local";
import { seedCities } from "@/server/db/seed/cities";
import { checkDatabase, restoreBackup, runBackup } from "@/server/lib/backup";

// NFR-9, NFR-14: a backup taken while the store is running can be restored, database and photos.

let dir: string;
let db: LocalDB;
const at = (...parts: string[]) => path.join(dir, ...parts);
const DAY = 86_400_000;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "store-backup-test-"));
  db = openDatabase(at("live/store.db"));
  runMigrations(db);
  seedCities(db as unknown as DB); // still in the -wal file: the connection stays open during the backup
  mkdirSync(at("live/uploads/products/1"), { recursive: true });
  writeFileSync(at("live/uploads/products/1/a-320.webp"), "photo");
});
afterEach(() => {
  db.$client.close();
  rmSync(dir, { recursive: true, force: true });
});

const backup = (now?: number) =>
  runBackup({ databasePath: at("live/store.db"), uploadsDir: at("live/uploads"), backupDir: at("backups"), remote: at("remote"), now });

it("restores the database and uploads from the off-server copy", async () => {
  const made = await backup();
  expect(made.offServer).toBe(true);
  expect(made.rows.cities).toBeGreaterThan(0);
  expect(readdirSync(at("backups"))).toEqual([path.basename(made.file)]); // no leftovers

  const restored = await restoreBackup({ file: at("remote/db", path.basename(made.file)), into: at("restored"), remote: at("remote") });
  expect(restored.rows).toEqual(made.rows);
  expect(readFileSync(at("restored/uploads/products/1/a-320.webp"), "utf8")).toBe("photo");
  // The restored file opens as a normal store database.
  expect(checkDatabase(restored.database).tables).toBe(made.tables);
});

it("keeps 7 days here and 30 days off the server, and photos deleted in the store", async () => {
  const today = Date.parse("2026-12-12T22:00:00Z");
  await backup(today - 31 * DAY);
  await backup(today - 8 * DAY);
  rmSync(at("live/uploads/products/1/a-320.webp"));
  await backup(today);
  expect(readdirSync(at("backups"))).toEqual(["store-2026-12-12.db.gz"]);
  expect(readdirSync(at("remote/db"))).toEqual(["store-2026-12-04.db.gz", "store-2026-12-12.db.gz"]);
  expect(existsSync(at("remote/uploads/products/1/a-320.webp"))).toBe(true);
});

it("refuses to overwrite a store, and leaves nothing behind for a damaged backup", async () => {
  const made = await backup();
  await expect(restoreBackup({ file: made.file, into: at("live") })).rejects.toThrow(/already exists/);
  writeFileSync(at("bad.db.gz"), readFileSync(made.file).subarray(0, 500));
  await expect(restoreBackup({ file: at("bad.db.gz"), into: at("empty") })).rejects.toThrow();
  expect(existsSync(at("empty/store.db"))).toBe(false);
});

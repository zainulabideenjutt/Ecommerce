import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { MIGRATIONS_FOLDER, openDatabase, runMigrations } from "@/server/db/client";

// The migration that rebuilds `user` to add the phone columns.
const USER_REBUILD = "20261203090740_m2_customer_coupons_payments";
const before = mkdtempSync(path.join(tmpdir(), "migrations-before-"));
for (const name of readdirSync(MIGRATIONS_FOLDER)) {
  if (name < USER_REBUILD) {
    cpSync(path.join(MIGRATIONS_FOLDER, name), path.join(before, name), { recursive: true });
  }
}
afterAll(() => rmSync(before, { recursive: true, force: true }));

describe("runMigrations", () => {
  it("keeps passwords and sessions when a migration rebuilds the user table", () => {
    const db = openDatabase(":memory:");
    runMigrations(db, before);
    const sqlite = db.$client;
    sqlite.exec(`
      insert into user (id, name, email, role) values ('u1', 'Admin', 'a@example.com', 'admin');
      insert into account (id, account_id, provider_id, user_id, password, created_at, updated_at)
        values ('a1', 'u1', 'credential', 'u1', 'hash', 0, 0);
      insert into session (id, token, user_id, expires_at, created_at, updated_at)
        values ('s1', 't1', 'u1', 9999999999999, 0, 0);
    `);

    runMigrations(db);

    const count = (table: string) =>
      (sqlite.prepare(`select count(*) as n from ${table}`).get() as { n: number }).n;
    expect(count("account")).toBe(1);
    expect(count("session")).toBe(1);
    expect(sqlite.pragma("foreign_keys", { simple: true })).toBe(1);
    expect(sqlite.pragma("foreign_key_check")).toEqual([]);
  });
});

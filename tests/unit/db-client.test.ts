import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { openDatabase } from "@/server/db/client";

// Two connections to one file, like the web server and the job worker.
const dir = mkdtempSync(path.join(tmpdir(), "db-client-"));
const file = path.join(dir, "store.db");
const web = openDatabase(file);
const worker = openDatabase(file);
web.$client.exec("create table counters (id integer primary key, n integer not null)");
web.$client.exec("insert into counters (id, n) values (1, 0)");
afterAll(() => {
  web.$client.close();
  worker.$client.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("openDatabase transactions", () => {
  it("take the write lock when they begin, so another connection waits instead of failing", () => {
    web.transaction(() => {
      // While this transaction is open, a second writer can't even start (no wait: busy_timeout 0).
      worker.$client.pragma("busy_timeout = 0");
      expect(() => worker.$client.exec("begin immediate")).toThrow(/database is locked/);
      worker.$client.pragma("busy_timeout = 5000");
    });
  });

  it("still honours an explicit behavior", () => {
    web.transaction(() => {
      worker.$client.pragma("busy_timeout = 0");
      // A deferred transaction holds no lock until it writes, so the other connection can begin.
      worker.$client.exec("begin immediate");
      worker.$client.exec("rollback");
      worker.$client.pragma("busy_timeout = 5000");
    }, { behavior: "deferred" });
  });
});

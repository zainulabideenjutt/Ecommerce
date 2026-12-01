import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { DB } from "@/server/db/client";
import { jobs } from "@/server/db/schema";
import { SqliteQueue } from "@/server/queue/sqlite-queue";
import { createTestDb } from "../setup/db";

let db: DB;
let now: number;
let queue: SqliteQueue;

const row = (id: number) => db.select().from(jobs).where(eq(jobs.id, id)).get()!;

beforeEach(() => {
  db = createTestDb();
  now = 1_000_000;
  queue = new SqliteQueue(db, { now: () => now, backoffMs: () => 1_000, lockTimeoutMs: 60_000 });
});

describe("SqliteQueue", () => {
  it("enqueues → runs → marks done", async () => {
    const seen: unknown[] = [];
    const id = await queue.enqueue("email.send", { to: "a@b.pk" });
    expect(row(id).status).toBe("pending");

    const result = await queue.process({ "email.send": (payload) => void seen.push(payload) });

    expect(result).toEqual({ claimed: 1, succeeded: 1, retried: 0, failed: 0 });
    expect(seen).toEqual([{ to: "a@b.pk" }]);
    expect(row(id)).toMatchObject({ status: "done", attempts: 1, completedAt: now, lockedBy: null });
  });

  it("does not run a job before its runAt", async () => {
    const id = await queue.enqueue("later", {}, { delayMs: 5_000 });
    expect((await queue.process({ later: () => {} })).claimed).toBe(0);
    now += 5_000;
    expect((await queue.process({ later: () => {} })).succeeded).toBe(1);
    expect(row(id).status).toBe("done");
  });

  it("retries a failing job with backoff, then succeeds", async () => {
    let calls = 0;
    const handlers = {
      flaky: () => {
        calls++;
        if (calls === 1) throw new Error("SMTP timeout");
      },
    };
    const id = await queue.enqueue("flaky", {}, { maxAttempts: 3 });

    expect(await queue.process(handlers)).toMatchObject({ retried: 1 });
    expect(row(id)).toMatchObject({ status: "pending", attempts: 1, lastError: "SMTP timeout", runAt: now + 1_000 });

    expect((await queue.process(handlers)).claimed).toBe(0); // backoff not over yet
    now += 1_000;
    expect(await queue.process(handlers)).toMatchObject({ succeeded: 1 });
    expect(row(id)).toMatchObject({ status: "done", attempts: 2, lastError: null });
  });

  it("marks a job failed after maxAttempts", async () => {
    const id = await queue.enqueue("broken", {}, { maxAttempts: 2 });
    const handlers = {
      broken: () => {
        throw new Error("always fails");
      },
    };
    await queue.process(handlers);
    now += 1_000;
    const result = await queue.process(handlers);
    expect(result).toMatchObject({ failed: 1, retried: 0 });
    expect(row(id)).toMatchObject({ status: "failed", attempts: 2, lastError: "always fails" });
    now += 10_000;
    expect((await queue.process(handlers)).claimed).toBe(0);
  });

  it("fails a job with no registered handler immediately", async () => {
    const id = await queue.enqueue("unknown.type", {});
    expect(await queue.process({})).toMatchObject({ failed: 1 });
    expect(row(id).status).toBe("failed");
    expect(row(id).lastError).toMatch(/No handler/);
  });

  it("runs due jobs in runAt order and respects the batch limit", async () => {
    const order: string[] = [];
    await queue.enqueue("t", "b", { runAt: now - 10 });
    await queue.enqueue("t", "a", { runAt: now - 20 });
    await queue.enqueue("t", "c", { runAt: now });
    const handlers = { t: (p: string) => void order.push(p) };
    expect((await queue.process(handlers, { limit: 2 })).claimed).toBe(2);
    await queue.process(handlers);
    expect(order).toEqual(["a", "b", "c"]);
  });

  it("does not hand the same job to two workers", async () => {
    await queue.enqueue("t", {});
    const second = new SqliteQueue(db, { now: () => now });
    let runs = 0;
    const slow = {
      t: async () => {
        runs++;
        expect((await second.process({ t: () => void runs++ })).claimed).toBe(0);
      },
    };
    await queue.process(slow);
    expect(runs).toBe(1);
  });

  it("reclaims a job whose worker crashed (stale lock)", async () => {
    const id = await queue.enqueue("t", {});
    db.update(jobs).set({ status: "running", lockedAt: now, lockedBy: "dead", attempts: 1 }).where(eq(jobs.id, id)).run();

    expect((await queue.process({ t: () => {} })).claimed).toBe(0); // lock still fresh
    now += 60_001;
    expect(await queue.process({ t: () => {} })).toMatchObject({ succeeded: 1 });
    expect(row(id)).toMatchObject({ status: "done", attempts: 2 });
  });
});

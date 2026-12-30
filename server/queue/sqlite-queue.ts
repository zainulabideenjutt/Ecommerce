import { and, asc, eq, inArray, lt, lte, min, sql } from "drizzle-orm";
import type { DB } from "../db/client";
import { jobs } from "../db/schema";
import type {
  EnqueueOptions,
  Job,
  JobHandler,
  JobHandlers,
  ProcessOptions,
  ProcessResult,
  Queue,
} from "./types";
import { PermanentJobError } from "./types";

export interface SqliteQueueOptions {
  /** Clock, injectable for tests. */
  now?: () => number;
  /** A running job older than this is assumed crashed and is reclaimed. Default 10 min. */
  lockTimeoutMs?: number;
  /** Delay before retry n (1-based). Default 30s, 60s, 120s… capped at 1h. */
  backoffMs?: (attempt: number) => number;
  /** Invoked whenever a job is scheduled for future execution or retry (e.g. DO Alarms). */
  onSchedule?: (runAt: number) => void;
}

const defaultBackoff = (attempt: number) => Math.min(30_000 * 2 ** (attempt - 1), 3_600_000);

export class SqliteQueue implements Queue {
  private readonly now: () => number;
  private readonly lockTimeoutMs: number;
  private readonly backoffMs: (attempt: number) => number;
  private readonly onSchedule?: (runAt: number) => void;

  constructor(
    private readonly db: DB,
    options: SqliteQueueOptions = {},
  ) {
    this.now = options.now ?? Date.now;
    this.lockTimeoutMs = options.lockTimeoutMs ?? 10 * 60_000;
    this.backoffMs = options.backoffMs ?? defaultBackoff;
    this.onSchedule = options.onSchedule;
  }

  async enqueue<P>(type: string, payload: P, options: EnqueueOptions = {}): Promise<number> {
    const now = this.now();
    const runAt = options.runAt ?? now + (options.delayMs ?? 0);
    const row = this.db
      .insert(jobs)
      .values({
        type,
        payload,
        runAt,
        maxAttempts: options.maxAttempts ?? 5,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: jobs.id })
      .get();
    this.onSchedule?.(runAt);
    return row.id;
  }

  /** Earliest pending job timestamp, or null when no pending jobs remain. */
  nextPendingRunAt(): number | null {
    return this.db
      .select({ next: min(jobs.runAt) })
      .from(jobs)
      .where(eq(jobs.status, "pending"))
      .get()?.next ?? null;
  }

  async process(handlers: JobHandlers, options: ProcessOptions = {}): Promise<ProcessResult> {
    const defaultWorkerId = typeof process !== "undefined" && process.pid ? `worker-${process.pid}` : "worker-do";
    const claimed = this.claim(options.limit ?? 10, options.workerId ?? defaultWorkerId);
    const result: ProcessResult = { claimed: claimed.length, succeeded: 0, retried: 0, failed: 0 };

    for (const job of claimed) {
      const handler = handlers[job.type] as JobHandler<unknown> | undefined;
      try {
        if (!handler) throw new Error(`No handler registered for job type "${job.type}"`);
        await handler(job.payload, job);
        this.complete(job.id);
        result.succeeded++;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const final = !handler || error instanceof PermanentJobError || job.attempt >= job.maxAttempts;
        this.fail(job, message, final);
        if (final) result.failed++;
        else result.retried++;
      }
    }
    return result;
  }

  /** Atomically moves due jobs to "running" (and reclaims stale locks). */
  private claim(limit: number, workerId: string): Job[] {
    const now = this.now();
    return this.db.transaction((tx) => {
      tx.update(jobs)
        .set({ status: "pending", lockedAt: null, lockedBy: null, updatedAt: now })
        .where(and(eq(jobs.status, "running"), lt(jobs.lockedAt, now - this.lockTimeoutMs)))
        .run();

      const due = tx
        .select({ id: jobs.id })
        .from(jobs)
        .where(and(eq(jobs.status, "pending"), lte(jobs.runAt, now)))
        .orderBy(asc(jobs.runAt), asc(jobs.id))
        .limit(limit)
        .all();
      if (due.length === 0) return [];

      const rows = tx
        .update(jobs)
        .set({
          status: "running",
          lockedAt: now,
          lockedBy: workerId,
          attempts: sql`${jobs.attempts} + 1`,
          updatedAt: now,
        })
        .where(inArray(jobs.id, due.map((d) => d.id)))
        .returning()
        .all();

      return rows
        .sort((a, b) => a.runAt - b.runAt || a.id - b.id)
        .map((r) => ({
          id: r.id,
          type: r.type,
          payload: r.payload,
          attempt: r.attempts,
          maxAttempts: r.maxAttempts,
        }));
    });
  }

  private complete(id: number): void {
    const now = this.now();
    this.db
      .update(jobs)
      .set({ status: "done", completedAt: now, lockedAt: null, lockedBy: null, lastError: null, updatedAt: now })
      .where(eq(jobs.id, id))
      .run();
  }

  private fail(job: Job, message: string, final: boolean): void {
    const now = this.now();
    const nextRunAt = final ? undefined : now + this.backoffMs(job.attempt);
    if (!process.env.VITEST) {
      console.error("[queue] job failed", {
        id: job.id,
        type: job.type,
        attempt: job.attempt,
        maxAttempts: job.maxAttempts,
        final,
        message: message.slice(0, 500),
      });
    }
    this.db
      .update(jobs)
      .set({
        status: final ? "failed" : "pending",
        runAt: nextRunAt,
        lastError: message.slice(0, 2000),
        lockedAt: null,
        lockedBy: null,
        updatedAt: now,
      })
      .where(eq(jobs.id, job.id))
      .run();
    if (nextRunAt !== undefined) {
      this.onSchedule?.(nextRunAt);
    }
  }
}

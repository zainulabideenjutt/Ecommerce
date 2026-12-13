/**
 * Queue interface. The SQLite driver is used now; a Redis + BullMQ driver can
 * implement the same interface later without touching callers.
 */

export interface EnqueueOptions {
  /** Delay before the job may run, in ms. */
  delayMs?: number;
  /** Absolute time (unix ms) the job may run. Wins over delayMs. */
  runAt?: number;
  /** Total tries before the job is marked failed. Default 5. */
  maxAttempts?: number;
}

export interface Job<P = unknown> {
  id: number;
  type: string;
  payload: P;
  /** 1 on the first try. */
  attempt: number;
  maxAttempts: number;
}

export type JobHandler<P = unknown> = (payload: P, job: Job<P>) => void | Promise<void>;

/** Thrown by a handler when trying again can't help: the job is marked failed at once. */
export class PermanentJobError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentJobError";
  }
}

/** Job type → handler. Each job type is registered once, in server/queue/handlers.ts. */
export type JobHandlers = Record<string, JobHandler<never>>;

export interface ProcessOptions {
  /** Max jobs to claim in this batch. Default 10. */
  limit?: number;
  /** Identifies the worker in locked_by. */
  workerId?: string;
}

export interface ProcessResult {
  claimed: number;
  succeeded: number;
  /** Failed this try but will be retried. */
  retried: number;
  /** Failed for good (out of attempts, or no handler). */
  failed: number;
}

export interface Queue {
  enqueue<P>(type: string, payload: P, options?: EnqueueOptions): Promise<number>;
  /** Claims due jobs and runs them with the given handlers. */
  process(handlers: JobHandlers, options?: ProcessOptions): Promise<ProcessResult>;
}

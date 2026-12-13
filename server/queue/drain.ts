import { jobHandlers } from "./handlers";
import { getQueue } from "./index";

let running = false;
let again = false;
let waitUntilHook: ((promise: Promise<unknown>) => void) | undefined;

/** Registers Durable Object ctx.waitUntil so background queue drains finish cleanly in Workers. */
export function setWaitUntil(fn: ((promise: Promise<unknown>) => void) | undefined): void {
  waitUntilHook = fn;
}

async function runDrain(): Promise<void> {
  try {
    do {
      again = false;
      const workerId = typeof process !== "undefined" && process.pid ? `web-${process.pid}` : "do";
      while ((await getQueue().process(jobHandlers, { limit: 5, workerId })).claimed > 0);
    } while (again);
  } catch (error) {
    console.error("[queue] inline drain failed", error);
  } finally {
    running = false;
  }
}

/**
 * Runs due jobs in this process shortly after a request enqueues them, so an uploaded
 * photo is ready in seconds instead of at the next cron tick.
 */
export function drainSoon(): void {
  if (process.env.VITEST || process.env.QUEUE_INLINE_DRAIN === "off") return;
  if (running) {
    again = true;
    return;
  }
  running = true;
  if (waitUntilHook) {
    waitUntilHook(runDrain());
  } else {
    setTimeout(() => void runDrain(), 0);
  }
}

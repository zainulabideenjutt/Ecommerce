import { jobHandlers } from "./handlers";
import { getQueue } from "./index";

let running = false;
let again = false;

/**
 * Runs due jobs in this process shortly after a request enqueues them, so an uploaded
 * photo is ready in seconds instead of at the next cron tick. It never blocks the
 * request, and `npm run worker` (cron) still picks up anything left over.
 */
export function drainSoon(): void {
  if (process.env.VITEST || process.env.QUEUE_INLINE_DRAIN === "off") return;
  if (running) {
    again = true;
    return;
  }
  running = true;
  setTimeout(async () => {
    try {
      do {
        again = false;
        while ((await getQueue().process(jobHandlers, { limit: 5, workerId: `web-${process.pid}` })).claimed > 0);
      } while (again);
    } catch (error) {
      console.error("[queue] inline drain failed", error);
    } finally {
      running = false;
    }
  }, 0);
}

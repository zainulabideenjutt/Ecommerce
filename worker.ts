import "dotenv/config";
import { getQueue } from "./server/queue";
import { jobHandlers } from "./server/queue/handlers";

/**
 * Job worker. Cron runs it every minute: `* * * * * cd /app && npm run worker`.
 * Processes due jobs in batches until none are left or the time budget runs out.
 */
const BUDGET_MS = 50_000;
const started = Date.now();
const totals = { claimed: 0, succeeded: 0, retried: 0, failed: 0 };

const queue = getQueue();
while (Date.now() - started < BUDGET_MS) {
  const batch = await queue.process(jobHandlers, { limit: 10 });
  totals.claimed += batch.claimed;
  totals.succeeded += batch.succeeded;
  totals.retried += batch.retried;
  totals.failed += batch.failed;
  if (batch.claimed === 0) break;
}

console.log(`[worker] ${JSON.stringify(totals)} in ${Date.now() - started}ms`);

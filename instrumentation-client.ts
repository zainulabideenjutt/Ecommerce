import { z } from "zod";

// Runs in the browser before any other app code (nextjs.org/docs/app/api-reference/file-conventions/instrumentation-client).
// The Content-Security-Policy forbids eval, so Zod is told not to try its eval-based fast path.
z.config({ jitless: true });

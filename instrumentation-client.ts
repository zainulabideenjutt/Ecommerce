// Runs in the browser before any other app code (nextjs.org/docs/app/api-reference/file-conventions/instrumentation-client).
// The Content-Security-Policy forbids eval, so Zod is told not to try its eval-based fast path.
// Matches Zod v4's z.config({ jitless: true }) via globalThis.__zod_globalConfig without pulling
// Zod (~96 KB) into the root entry chunk on storefront pages that don't validate schemas at boot.
const zodGlobal = globalThis as { __zod_globalConfig?: Record<string, unknown> };
zodGlobal.__zod_globalConfig = { ...zodGlobal.__zod_globalConfig, jitless: true };

# Testing and checks

Read this before writing tests or running a phase gate. CLAUDE.md has the short version.

## Layers
| Layer | What | When |
| --- | --- | --- |
| Vitest | Unit + API tests for services and routes | Written with the code, every phase |
| Playwright (`tests/e2e/`) | Regression suite at 375 / 768 / 1280 | Phase gate, before any dependency upgrade (NFR-13) |
| agent-browser | Claude checks changed screens in real Chrome | Once per phase that changes UI, after the tests pass |

- Every service in `server/services` has Vitest tests (pricing, coupons, delivery, stock, order state machine are mandatory).
- API tests run on a fresh in-memory SQLite DB with migrations applied.
- Playwright covers guest COD checkout at 375 and 1280 before any phase is called done (from Phase 7).
- A bug found by hand or in the browser gets a Vitest or Playwright test.

## Running tests cheaply
- While building: `npm run typecheck` and only the affected tests (`npx vitest run tests/unit/<file>`, `npx playwright test tests/e2e/<file> --project=desktop-1280`).
- At the gate, once: `npm run typecheck && npm run lint && npm test`, then `npx playwright test --reporter=line 2>&1 | tail -40`.
- After a failure, re-run only the failing spec (`-g "<title>"` or the file), not the whole suite. Read `test-results/playwright/<test>/error-context.md` instead of re-running to see why.
- Before Playwright, clear sign-in limits in the local DB: `delete from rate_limits where key like 'auth:%'` (`.data/store.db`).
- Pipe long output through `tail` / `grep`.

## Quick check for one change (seconds, not minutes)
- Test against a production build: `npm run build` (~20 s), then `npm run start` on :3000. Pages answer in ~0.1 s instead of 1–3 s per first visit on the dev server.
- Write one focused spec for the change (`tests/e2e/<feature>.spec.ts`, 2–4 tests covering the whole flow; see `app-shell.spec.ts`).
- Run it at the three sizes without the setup project: `npm run test:e2e:quick -- tests/e2e/<feature>.spec.ts` (~10 s). Then only the existing specs for the same screens; add `--project=setup` when a spec signs in as admin.
- Look at pages with `npm run screens -- /path /other-path` (screenshots at 375/768/1280 in light and dark in `test-results/screens/`, plus one text line per screen: status, sideways scroll, console errors). Open only the few images that matter.
- The shared QA categories (slugs ending in `-qa`, e.g. `cart-qa`, `returns-qa`) are hidden in the dev database: switch the one a spec uses on (`is_active=1`) for the run and off again after, or its product pages 404 and its checkout calls fail with "no longer available".

## Before a launch or a big upgrade
- **Browsers (NFR-2):** `npm run test:e2e:browsers` makes one purchase on iPhone Safari's engine, Android Chrome, desktop Firefox and desktop Chrome. Needs `npx playwright install firefox webkit` and, once, `sudo npx playwright install-deps webkit`.
- **Speed (NFR-3):** Lighthouse mobile on a production build. Plain `localhost:3000` is HTTP/1.1, which makes pages with many small scripts look slower than they are behind Cloudflare.
- **Backups (NFR-14):** `npm run backup -- --drill`.
- API routes get a standard `Request` through `server/lib/plain-request.ts`. Vitest calls Hono directly and skips that step, so also try DELETE and upload requests on the running build.

## agent-browser check (once per UI phase)
- Load the skill first (`agent-browser skills get core`); use a named session (`agent-browser session id --scope worktree --prefix task`). Wait for `networkidle` before clicking.
- Check only pages changed in the phase, at 375, 768 and 1280, in **light and dark** (set `localStorage.theme`).
- Check by text, not images: horizontal scroll via `eval 'document.documentElement.scrollWidth-document.documentElement.clientWidth'`, plus `errors` and `console`; use `snapshot -i` to verify elements and open menus.
- Save screenshots for the user to `test-results/agent-browser/phase-NN/<page>-<theme>-<width>.png`, but **open at most ~4 yourself** (the key changed screens). Open another only when a text check flags a problem there.
- Batch fixes, then re-check once. Don't screenshot after each small CSS tweak.
- Only `localhost` and seeded test data.

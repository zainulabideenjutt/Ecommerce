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

## agent-browser check (once per UI phase)
- Load the skill first (`agent-browser skills get core`); use a named session (`agent-browser session id --scope worktree --prefix task`). Wait for `networkidle` before clicking.
- Check only pages changed in the phase, at 375, 768 and 1280, in **light and dark** (set `localStorage.theme`).
- Check by text, not images: horizontal scroll via `eval 'document.documentElement.scrollWidth-document.documentElement.clientWidth'`, plus `errors` and `console`; use `snapshot -i` to verify elements and open menus.
- Save screenshots for the user to `test-results/agent-browser/phase-NN/<page>-<theme>-<width>.png`, but **open at most ~4 yourself** (the key changed screens). Open another only when a text check flags a problem there.
- Batch fixes, then re-check once. Don't screenshot after each small CSS tweak.
- Only `localhost` and seeded test data.

# CLAUDE.md

Single-vendor, mobile-first e-commerce store for Pakistan (PKR, +92 phones, Pakistani cities).

**Source of truth:** `E-commerce Website — Functional Requirements (Pakistan).md`. Every feature maps to an FR-* / NFR-* ID in that doc. If code and doc disagree, the doc wins; if the doc is silent, ask before inventing behaviour. The approved schema, endpoints and pages live in `docs/PLAN.md`.

## Tech stack (exactly as specified — do not swap)

| Layer | Choice |
| --- | --- |
| Framework | vinext (Next.js App Router API on Vite). Storefront and admin (`/admin`) in one app, SSR for SEO |
| UI | UI SDK (`@ui-sdk/react`, headless) + Tailwind CSS v4 |
| Client data | TanStack DB collections (cart, wishlist, admin lists) on TanStack Query; TanStack Table for admin tables; TanStack Form + Zod for forms |
| Backend / API | Hono mounted inside the vinext app at `/api`; Zod validation; Hono RPC client (`hc`) for type-safe calls |
| Auth | Better Auth (email/phone + password, phone OTP, sessions, Admin/Staff roles), handler at `/api/auth/*` |
| Database | SQLite in WAL mode via Drizzle ORM (`better-sqlite3` driver) + drizzle-kit migrations. Keep queries D1-compatible |
| Background jobs | `jobs` table in SQLite, processed every minute by a worker/cron, behind a `Queue` interface (swappable to Redis + BullMQ) |
| File storage | Local disk (`/uploads`) behind a `Storage` interface (Cloudflare R2 later) |
| Images | Resized + converted to WebP on upload with `sharp` |
| Email | SMTP via Nodemailer |
| Testing | Vitest (API + business logic); Playwright (checkout flow at mobile and desktop sizes) |

### Pinned versions (NFR-13)

Exact versions, no `^` or `~`, for these three. Upgrade only after the full checkout test suite passes.

| Package | Version |
| --- | --- |
| `vinext` | `1.4.7` |
| `@ui-sdk/react` / `@ui-sdk/core` | `0.1.0-beta.23` |
| `@tanstack/db` / `@tanstack/react-db` | `1.0.0-rc.1.6` |

Pin every other dependency exactly too (`save-exact=true` in `.npmrc`) and commit the lockfile.

## Folder structure

Scaffolded with the official starter (`create-vinext-app --platform node`), which uses a **top-level `app/`** and the `@/*` alias for the project root. Everything else sits beside it at the top level (no `src/`).

```
.
├── CLAUDE.md
├── docs/PLAN.md, docs/PHASES.md    # approved schema/endpoints/pages, phase-by-phase plan
├── vite.config.ts                  # vinext plugin, dev port 3000
├── next.config.ts                  # serverExternalPackages: better-sqlite3
├── drizzle.config.ts               # drizzle-kit (schema → server/db/migrations)
├── vitest.config.ts                # projects: unit, api
├── playwright.config.ts            # installed Chrome, projects at 375 / 768 / 1280
├── app/                            # vinext App Router (UI only, no business rules)
│   ├── layout.tsx, globals.css     # Tailwind v4 via @tailwindcss/postcss
│   ├── (store)/                    # storefront routes
│   ├── admin/                      # admin routes + layout (role-guarded)
│   ├── api/[[...route]]/route.ts   # mounts the Hono app (@hono/vercel handle)
│   └── uploads/[...key]/route.ts   # serves files from UPLOADS_DIR
├── server/                         # ALL business rules live here
│   ├── app.ts                      # Hono root (basePath /api, chained routes); exports AppType
│   ├── routes/                     # thin Hono routers: validate → call service → respond
│   ├── services/                   # pricing, stock, coupons, delivery, orders (state machine), returns, reports
│   ├── db/
│   │   ├── client.ts               # better-sqlite3, WAL, foreign_keys=ON, busy_timeout; getDb/setDb
│   │   ├── schema/*.ts             # Drizzle tables, one file per domain
│   │   └── migrations/             # drizzle-kit output (+ hand-written FTS5 migration later)
│   ├── auth/                       # Better Auth config + role middleware
│   ├── payments/                   # PaymentGateway interface + cod, jazzcash, easypaisa (no card/bank gateway in v1)
│   ├── couriers/                   # CourierProvider interface + leopards
│   ├── queue/                      # Queue interface, SqliteQueue, handlers registry
│   ├── storage/                    # Storage interface + LocalDiskStorage, serveUpload
│   ├── notify/                     # email (nodemailer) + WhatsAppProvider (console driver first) + templates; no SMS
│   ├── pdf/                        # invoice PDF
│   └── lib/                        # env, errors (one error shape), validate (zod), crypto, rate-limit
├── shared/                         # pure code used by server AND client: money, phone, slug, Zod schemas, enums
├── client/                         # rpc.ts (Hono RPC client), collections/ (TanStack DB), hooks/
├── components/                     # ui/ (styled UI SDK wrappers), store/, admin/
├── i18n/                           # t() + message catalogs (en only in v1, keys ready for ur)
├── scripts/                        # migrate.ts, seed.ts
├── tests/
│   ├── setup/                      # in-memory DB helpers
│   ├── unit/                       # Vitest: pure logic + services
│   ├── api/                        # Vitest: Hono routes via app.request()/testClient
│   └── e2e/                        # Playwright
└── worker.ts                       # job runner entry (cron every minute)
```

Runtime data lives **outside the deploy folder**: `DATA_DIR` (SQLite file) and `UPLOADS_DIR` (images) come from env, default `./.data/` in dev (gitignored). Never set `NODE_ENV` in `.env` (it breaks production builds). Never write either inside the build output.

## Coding rules

### Business rules — server only (NFR-15)
- Prices, sale-price windows, stock, coupons, delivery fee, GST, COD limits, order status transitions and permissions are computed and enforced **only in `server/services`**. The client may display server-quoted numbers; it never computes totals that get submitted.
- The checkout API ignores any price/total sent by the client. It re-reads prices, re-checks stock and re-validates the coupon inside one DB transaction (FR-5.5).
- Stock decrement is atomic: `UPDATE … SET stock = stock - :q WHERE id = :id AND stock >= :q`; zero rows affected → reject the order.
- Order status changes go through one function (`orders.transition()`), which checks the allowed-transition map, writes `order_status_history`, writes the activity log, and enqueues the customer notification (FR-A3.2).
- Online payments are marked Paid only after server-side verification of the gateway callback (FR-P.2).

### API
- Routes are thin: Zod-validate input (`@hono/zod-validator`), call a service, return JSON. No SQL in routes.
- Errors use one shape: `{ error: { code, message, fields? } }` with proper HTTP status. Messages are customer-friendly English.
- Every mutating admin endpoint checks role (Admin vs Staff) in middleware and writes to `activity_log` (FR-A8.2).
- Rate-limit login, OTP, checkout, order lookup and contact form (NFR-7).
- CSRF: Better Auth origin checks + same-site cookies; Hono `csrf()` middleware on `/api`.
- Gateways and couriers are only reached through `PaymentGateway` / `CourierProvider` interfaces (FR-P.4, FR-S.4). One class per provider.
- **Auth (Phase 2):** Better Auth in `server/auth/index.ts` (`getAuth()`; email + password, argon2id hashes, admin plugin, sign-in limited to 5/min per IP in the `rate_limits` table, origin/CSRF check forced on even in tests). Mounted at `/api/auth/*` in `server/app.ts`. Roles and permissions live in `server/auth/permissions.ts` (`admin`, `staff`, `customer`). Admin API routes use `requireStaff` + `requireAdmin` / `requirePermission(resource, action)` from `server/auth/middleware.ts`; admin pages call `requireStaffPage()` from `server/auth/page.ts` themselves, because layouts and pages render in parallel.
- Auth schema: regenerate with `npx auth generate --config server/auth/cli-config.ts --output server/db/schema/auth.ts --yes` (the local, pinned `auth` CLI; **don't** pass `--adapter`, it would bypass the Drizzle relations-v2 generator), then `npm run db:generate`.
- Log every important admin/staff action with `logActivity()` (FR-A8.2). Staff sign-ins are logged automatically.
- Side effects (email, WhatsApp, Leopards sync, CSV import, image processing) go through the `Queue` interface, never inline in a request.

### Data
- Money: integer **paisa** in the DB (`Rs. 1,499` = `149900`). Format only at display: `Rs. 1,499` (no decimals unless non-zero).
- Phones: stored normalized as `+923XXXXXXXXX`; validate `+92 3XX XXXXXXX` (also accept `03XX…` input and normalize).
- Timestamps: integer unix ms, UTC; display in `Asia/Karachi`.
- Secrets in `settings` (gateway keys, Leopards credentials) are AES-256-GCM encrypted with `APP_ENCRYPTION_KEY` (FR-A6.4, FR-A6.6) and never returned to the client in plain text.
- Never store card data (NFR-8). Gateway-hosted payment pages only.
- Sanitize admin rich text (product descriptions, pages) on save; render user content escaped (NFR-7).
- Schema changes only via drizzle-kit migrations; never edit an applied migration.

### Frontend
- Use the **frontend-design** skill for all UI work. Design mobile-first; every page must look right at **375px, 768px and 1280px**, with no horizontal scroll and 44×44px minimum touch targets (NFR-1).
- Design skills and their jobs (when they disagree, this order wins: CLAUDE.md → frontend-design → ui-sdk → ui-ux-pro-max):
  - **frontend-design**: visual direction. The Zain Wear brand set in Phase 1 is fixed; extend it, don't replace it.
  - **ui-sdk**: how components are built and tested.
  - **ui-ux-pro-max**: UX, accessibility, forms, navigation and performance checks for each new page or component (`python3 .claude/skills/ui-ux-pro-max/scripts/search.py "<query>" --domain ux`). Ignore its style, palette, font and component-library suggestions (e.g. shadcn/ui); they don't override the brand or UI SDK.
- Grid: 2 columns < 640px, 3 columns 640–1024px, 4 columns > 1024px. Mobile: hamburger menu, sticky add-to-cart bar, bottom-sheet filters. Tablet: collapsible filter sidebar. Desktop: always-visible sidebar, mega menu.
- Build from UI SDK primitives wrapped in `components/ui`; style with Tailwind tokens defined once. No second component library.
- Before using UI SDK, follow the `ui-sdk` skill and read `node_modules/@ui-sdk/react/docs/llms.txt`, then only the component pages you need. Style parts from `data-slot` and state attributes (`data-open`, `data-filled`…). `@layer ui-sdk;` stays above `@import "tailwindcss"`.
- A component that passes a function to a UI SDK part (render functions, callbacks) needs `"use client"` at the top of its file.
- Brand (Phase 1): **Zain Wear**, black and white. Wordmark in `components/brand/logo.tsx` (`inverse` for dark backgrounds). Tokens in `app/globals.css` `@theme`: `ink`, `muted`, `primary` (black), `primary-hover`, `primary-soft`, `surface`, `line`, `line-strong`, `on-primary`, `on-primary-muted`, and `sale` / `sale-soft` (red `#c8102e`), the **only** colour, for sale prices, discount badges and errors. No decorative strips. Light mode only. Never hard-code hex colours in components. Fonts self-hosted via Fontsource: Marcellus (display), Figtree (body). Icons: `lucide-react`, one file per icon: `import Menu from "lucide-react/icons/menu"` (never `from "lucide-react"`; lint blocks it because vinext cannot optimize that barrel). `lucide-react` stays in `optimizeDeps.exclude`, as @vitejs/plugin-rsc asks.
- `/dev/ui` previews every `components/ui` part for agent-browser checks; it 404s in production. Add new UI parts to it.
- Never put `hidden` and a display class (`inline-flex`, `flex`) on the same element at the same breakpoint; responsive pairs like `hidden lg:flex` are fine.
- Server components for catalog pages (SEO, NFR-10); client components only where interactive.
- All user-facing strings go through `t()` from `@/i18n` (Urdu later; no translations in v1).
- Images: `<img>` with WebP `srcset` from the upload pipeline, `loading="lazy"` below the fold, explicit width/height (NFR-4).
- Performance budget: < 3 s on 4G, Lighthouse mobile ≥ 80 (NFR-3).

### Approved decisions that refine the doc (see `docs/PLAN.md` §4, D1–D10)
- OTP and customer notifications go over **WhatsApp** (+ email), not SMS (D7).
- Payment methods: **COD, JazzCash, Easypaisa** only. No card gateway, no bank transfer (D8).
- Free-delivery threshold uses the subtotal **before** coupon discount (D6).
- Prices GST-inclusive by default; `tax.prices_include_tax` setting; per-product GST on invoices (D10).

### Scope
- Do **not** build anything listed under "Not in v1": multi-vendor, native apps, loyalty/referrals/gift cards, chat bots, AI recommendations, multi-currency/international shipping, Urdu translation.
- Do not add features the doc doesn't ask for. If something seems missing, ask.
- After each phase, report which FR/NFR IDs are done.

### Testing
- Every service in `server/services` has Vitest unit tests (pricing, coupons, delivery, stock, state machine are mandatory).
- API tests run against a fresh in-memory SQLite DB with migrations applied.
- Playwright covers guest COD checkout end-to-end at 375px and 1280px before any phase is called done.

Three layers, each with its own job:

| Layer | What it is | When |
| --- | --- | --- |
| Vitest | Unit + API tests for services and routes (business rules) | Written with the code, every phase |
| Playwright | Scripted end-to-end tests committed in `tests/e2e/`; the repeatable regression suite | Key user flows, every stage gate, before any dependency upgrade (NFR-13) |
| agent-browser skill | Claude drives a real Chrome against `npm run dev` to check the phase by hand: walks the phase's "You check" steps, reads console/page errors, captures screenshots | End of every phase that adds or changes UI |

agent-browser rules:
- Load the skill first (`agent-browser skills get core`); use `skills get dogfood` for the exploratory QA at each stage gate.
- Check every new or changed page at three viewports: `set viewport 375 812`, `768 1024`, `1280 800`.
- At each size check: no horizontal scroll, nothing cut off or overlapping, tap targets ≥ 44px, `errors` and `console` empty.
- Save screenshots to `test-results/agent-browser/phase-NN/<page>-<width>.png` (gitignored) and show them in the phase report. Playwright writes to `test-results/playwright/` so it never deletes them.
- Wait for `networkidle` before clicking: interactive parts do nothing until the page has hydrated.
- Use only `localhost` and seeded test data; never real customer data, real payment accounts or production credentials.
- A bug found with agent-browser is fixed **and** gets a Vitest or Playwright test so it can't come back.

## Build phases

The doc's 4 phases are **Stages 1–4**. Work is done in the smaller phases (0–20) listed in **`docs/PHASES.md`**, one at a time, each ending with its test gate and your approval.

1. **Stage 1 (Phases 0–9):** Catalog, cart, checkout with COD, basic admin (products + orders).
2. **Stage 2 (Phases 10–13):** Customer accounts, OTP, notifications, coupons, shipping zones.
3. **Stage 3 (Phases 14–16):** JazzCash/Easypaisa gateways, courier integration, returns.
4. **Stage 4 (Phases 17–20):** Reports, reviews, SEO polish, analytics, launch hardening.

## Commands

```
npm run dev          # vinext dev server → http://localhost:3000
npm run build        # production build (dist/)
npm run start        # vinext production server
npm run typecheck    # tsc --noEmit
npm run lint         # vinext lint (oxlint)
npm test             # vitest run (projects: unit, api)
npm run test:e2e     # playwright (starts dev server; Chrome at 375 / 768 / 1280)
npm run db:generate  # drizzle-kit generate (after schema changes)
npm run db:migrate   # apply migrations to DATA_DIR/store.db
npm run db:seed      # migrations + idempotent seeders (incl. first admin from ADMIN_EMAIL/ADMIN_PASSWORD)
npm run worker       # run due jobs once (cron calls this every minute)
```

First run: `cp .env.example .env`, set `APP_ENCRYPTION_KEY` (`openssl rand -base64 32`), `npm install`, `npm run db:migrate`, `npm run dev`.

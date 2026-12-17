# CLAUDE.md

Single-vendor, mobile-first e-commerce store for Pakistan ("Zain Wear": PKR, +92 phones, Pakistani cities).

**Source of truth:** `E-commerce Website — Functional Requirements (Pakistan).md`. Every feature maps to an FR-*/NFR-* ID. Doc wins over code; if the doc is silent, ask. Schema, endpoints and pages: `docs/PLAN.md`. Phases and test gates: `docs/PHASES.md`. UI rules: `docs/FRONTEND.md`. Test and browser-check rules: `docs/TESTING.md`. Read those only when the task needs them.

## Workflow (keep work high-quality and token-lean)
1. Read only what the task needs: its `docs/PHASES.md` entry, the relevant doc above, and the files you will change. Search with `grep`/`rg`, read line ranges; don't re-read a file already in context.
2. Plan once (short checklist), then make all related edits together. No edit → test → screenshot loop per line.
3. While building, run `npm run typecheck` and only the affected tests. Run the full gate once at the end (see `docs/TESTING.md`); after a failure re-run only the failing test.
4. Browser check once per UI phase, after tests pass: changed pages only, checked by text (`eval`, `errors`, `snapshot`); open at most ~4 screenshots.
5. Pipe long command output through `tail`/`grep`. Don't paste whole logs or files into replies.
6. Install or configure any library from its official docs; pin exact versions.
7. If the dev server on :3000 is down, start it yourself in the background (`npm run dev`) without asking. Never stop or restart a running one without asking; if new packages make Vite return 504 "Outdated Optimize Dep", ask for a restart.
8. End each phase with the report from `docs/PHASES.md` and wait for approval before committing.

## Stack (don't swap)
vinext 1.4.7 (Next.js App Router on Vite; storefront + `/admin` in one app, SSR) · shadcn/ui (Radix `radix-ui` 1.8.1, `shadcn` 4.23.1, radix-nova) + Tailwind v4, dnd-kit, sonner, next-themes · TanStack DB 1.0.0-rc.1.6 + Query, Table, Form + Zod · Hono at `/api` with Zod and RPC client `hc` · Better Auth (`/api/auth/*`) · SQLite WAL + Drizzle (`better-sqlite3`, D1-compatible queries) · `jobs` table + worker behind `Queue` · local disk behind `Storage` · `sharp` → WebP · Nodemailer · Vitest + Playwright.
Pin every dependency exactly (`.npmrc` save-exact); upgrade vinext, radix-ui/shadcn and TanStack DB only after the full checkout suite passes (NFR-13).

## Layout
Top-level `app/` (UI only, no business rules), `server/` (all business rules: `routes/` thin, `services/`, `db/schema`, `db/migrations`, `auth/`, `payments/`, `couriers/`, `queue/`, `storage/`, `notify/`, `lib/`), `shared/` (pure code for both sides), `client/`, `components/` (`ui/` = shadcn, generated; `admin/`, `store/`), `lib/utils.ts`, `i18n/`, `tests/{unit,api,e2e}`, `worker.ts`. Alias `@/*` = project root. `DATA_DIR`/`UPLOADS_DIR` from env (dev `./.data/`), never inside build output. Never set `NODE_ENV` in `.env`.

## Business rules: server only (NFR-15)
- Prices, sale windows, stock, coupons, delivery fee, GST, COD limits, order transitions and permissions are computed only in `server/services`. The client never computes totals that get submitted.
- Checkout ignores client prices: re-read prices, re-check stock, re-validate the coupon in one transaction (FR-5.5).
- Stock decrement is atomic (`UPDATE … SET stock = stock - :q WHERE id = :id AND stock >= :q`; 0 rows → reject).
- Order status changes only via `orders.transition()` (allowed map, `order_status_history`, activity log, customer notification) (FR-A3.2).
- Online payments are Paid only after server-side callback verification (FR-P.2).

## API
- Routes: Zod-validate (`@hono/zod-validator`) → service → JSON. No SQL in routes. One error shape `{ error: { code, message, fields? } }`, friendly English.
- Mutating admin endpoints: role check in middleware (`requireStaff` + `requireAdmin` / `requirePermission` from `server/auth/middleware.ts`) and `logActivity()` (FR-A8.2). Protected pages call `requireStaffPage()` (admin) or `requireCustomerPage()` (account) themselves; a signed-out visitor is sent to sign-in and back to the same URL (`proxy.ts` supplies it).
- Rate-limit login, OTP, checkout, order lookup, contact form (NFR-7). CSRF: Better Auth origin checks + same-site cookies + Hono `csrf()`.
- Gateways/couriers only through `PaymentGateway` / `CourierProvider` (one class per provider). Side effects (email, WhatsApp, courier sync, CSV import, images) only through `Queue`.
- Auth schema regen: `npx auth generate --config server/auth/cli-config.ts --output server/db/schema/auth.ts --yes` (no `--adapter`), then `npm run db:generate`.

## Data
- Money: integer paisa; display `Rs. 1,499`. Phones: store `+923XXXXXXXXX`, accept `03XX…`. Time: unix ms UTC, display `Asia/Karachi`.
- Settings secrets AES-256-GCM with `APP_ENCRYPTION_KEY`, never sent to the client. Never store card data (NFR-8).
- Sanitize admin rich text on save; escape user content (NFR-7). Schema changes only via drizzle-kit migrations; never edit an applied one.

## Frontend (details in `docs/FRONTEND.md`)
**Stitch first:** any new page or new UI design is designed in Google Stitch before any code is written; build it from that Stitch screen, then add it to the site.

shadcn/ui only, mobile-first (375/768/1280, no horizontal scroll, 44px targets below `lg`). Light + dark themes; tokens only in `app/globals.css`, never hard-coded colours. No form modals or side-drawer forms (all admin add/edit forms use dedicated `/new` and `/[id]` pages with a Back button and `loading.tsx` skeletons; `Popover` for quick edits; dialogs only for destructive confirmations). Lucide icons one file each (`lucide-react/icons/<name>`). Strings through `t()`.

## Decisions (`docs/PLAN.md` D1–D10)
WhatsApp (+ email) for OTP and notifications, no SMS (D7). Payments: COD, JazzCash, Easypaisa only (D8). Free-delivery threshold uses subtotal before coupon (D6). Prices GST-inclusive by default (D10).

## Scope
Not in v1: multi-vendor, native apps, loyalty/referrals/gift cards, chat bots, AI recommendations, multi-currency/international shipping, Urdu translation. Don't add features the doc doesn't ask for; ask. Report done FR/NFR IDs after each phase.

## Commands
`npm run dev` (:3000) · `build` · `start` · `typecheck` · `lint` · `test` (Vitest) · `test:e2e` (Playwright) · `db:generate` · `db:migrate` · `db:seed` (incl. first admin from `ADMIN_EMAIL`/`ADMIN_PASSWORD`) · `worker`.
First run: `cp .env.example .env`, set `APP_ENCRYPTION_KEY` (`openssl rand -base64 32`), `npm install`, `npm run db:migrate`, `npm run dev`.

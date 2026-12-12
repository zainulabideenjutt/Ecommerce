# Zain Wear

A mobile-first online store for the Pakistan market, starting with tracksuits. Prices are in PKR, phone numbers use the +92 format, delivery is by Leopards Courier, and customers pay **cash on delivery** after checking the parcel, or online with JazzCash or Easypaisa.

The storefront and the admin panel (`/admin`) are one app, built phase by phase with automated tests and a browser check at every step.

> **Status:** Phases 0–12, 14, 16 and 18 of 21 built: catalog, cart, COD checkout, order management, dashboard and content, customer accounts, notifications, coupons, JazzCash and Easypaisa, returns, refunds and exchanges, and reports with product CSV import/export. Next: Phase 13 (delivery zones) and Phase 15 (Leopards Courier). See [Roadmap](#roadmap).

---

## Contents

- [Project documents](#project-documents)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Testing on a phone](#testing-on-a-phone)
- [Scripts](#scripts)
- [Folder structure](#folder-structure)
- [Testing](#testing)
- [How we work: phases](#how-we-work-phases)
- [AI agent skills](#ai-agent-skills)
- [Key conventions](#key-conventions)
- [Admin access and roles](#admin-access-and-roles)
- [Deployment notes](#deployment-notes)
- [Troubleshooting](#troubleshooting)
- [Roadmap](#roadmap)

---

## Project documents

Read these in this order. Together they define what gets built and how.

| Document | Role |
| --- | --- |
| [`E-commerce Website — Functional Requirements (Pakistan).md`](E-commerce%20Website%20—%20Functional%20Requirements%20(Pakistan).md) | **Source of truth.** Every feature has an ID (`FR-*`, `NFR-*`). If the code and this document disagree, this document wins. |
| [`docs/PLAN.md`](docs/PLAN.md) | The approved technical plan: every database table, every API endpoint and every page, each mapped to the FR IDs it covers. §4 records decisions **D1–D10** that refine the requirements (for example WhatsApp instead of SMS, and COD + JazzCash + Easypaisa only). |
| [`docs/PHASES.md`](docs/PHASES.md) | The build order: 21 small phases (0–20) grouped into 4 stages. Each phase lists what to build, the FR IDs it covers, its tests, and what the owner checks by hand. |
| [`CLAUDE.md`](CLAUDE.md) | Working rules for anyone writing code here, human or AI: stack, folder layout, coding rules, testing rules, brand and UI rules. AI agents (Claude Code) read it automatically. |
| [`.env.example`](.env.example) | Every environment variable, with comments. Copy it to `.env`. |
| [`skills-lock.json`](skills-lock.json) | Pinned versions of the AI agent skills used in this project (see [AI agent skills](#ai-agent-skills)). |

---

## Tech stack

All versions are pinned exactly (no `^` or `~`, enforced by `.npmrc`). Upgrade vinext, shadcn/Radix and TanStack DB only after the full checkout test suite passes (NFR-13).

| Layer | Choice | Version |
| --- | --- | --- |
| Framework | [vinext](https://vinext.dev) (Next.js App Router API on Vite), React | vinext 1.4.7 · React 19.3.1 · Vite 8.4.0 |
| UI | [shadcn/ui](https://ui.shadcn.com) (Radix) + Tailwind CSS v4 + [lucide](https://lucide.dev) icons | shadcn 4.23.1 · radix-ui 1.8.1 · Tailwind 4.3.5 |
| Forms and tables | TanStack Form + Zod, TanStack Table | Form 1.33.6 · Table 9.3.1 · Zod 4.6.7 |
| Client data | TanStack DB on TanStack Query (cart, wishlist) | DB 1.0.0-rc.1.6 · Query 5.108.4 |
| API | [Hono](https://hono.dev) mounted at `/api`, with a typed RPC client | 4.13.23 |
| Auth | [Better Auth](https://www.better-auth.com): email + password, admin plugin, argon2id hashes | 1.7.29 |
| Database | SQLite (WAL mode) via [Drizzle ORM](https://orm.drizzle.team) + drizzle-kit migrations | Drizzle 1.0.0-rc.6 · better-sqlite3 13.2.0 |
| Background jobs | `jobs` table + worker, behind a `Queue` interface (swappable to Redis + BullMQ) | — |
| File storage | Local disk behind a `Storage` interface (swappable to Cloudflare R2) | — |
| Testing | Vitest (unit + API), Playwright (end-to-end in Chrome), agent-browser (manual browser checks) | Vitest 5.1.2 · Playwright 1.65.1 |
| Tooling | TypeScript, oxlint (via `vinext lint`) | TypeScript 7.0.2 · oxlint 1.96.0 |

**Design:** shadcn/ui with light and dark themes (toggle in the header; follows the device by default). Zinc neutrals, teal as the brand colour, amber as the accent, and red / green / sky only for meaning (sale and errors, success, info). Every colour pair meets WCAG AA in both themes. The fonts (Geist for all text, Marcellus for the wordmark) are bundled with the app, not loaded from Google.

---

## Getting started

### Prerequisites

| Tool | Why |
| --- | --- |
| **Node.js 22.12+** and npm | Runtime and package manager (`engines` in `package.json`) |
| **Google Chrome** | Playwright runs the end-to-end tests in the installed Chrome (`channel: "chrome"`), so no browser download is needed |
| Git | Version control |
| Python 3 *(optional)* | Only for the `ui-styling` / `design` agent skills' helper scripts |
| [agent-browser](https://github.com/vercel-labs/agent-browser) *(optional)* | Only for the per-phase browser checks: `npm i -g agent-browser && agent-browser install` |

### Setup

```bash
# 1. Get the code and install the exact pinned dependencies
git clone https://github.com/zainulabideenjutt/Ecommerce.git
cd Ecommerce
npm ci

# 2. Create your environment file
cp .env.example .env
```

Fill in `.env`:

| Variable | What to put |
| --- | --- |
| `APP_ENCRYPTION_KEY` | `openssl rand -base64 32` (encrypts payment and courier keys stored in the database) |
| `BETTER_AUTH_SECRET` | `openssl rand -base64 32` (signs sign-in sessions) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | Your first admin account. The password needs at least 10 characters. |
| `SMTP_URL`, `MAIL_FROM` | Optional. Email for order notifications (for example `smtps://user:password@smtp.example.com:465`). Leave empty to only log emails to the console. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional. Google sign-in for customers. |
| `DATA_DIR` | Leave `./.data` for development. In production, point it **outside** the deploy folder. |

> **Never set `NODE_ENV` in `.env`.** Vite sets it, and a development value breaks production builds.

```bash
# 3. Create the database: runs migrations, then adds settings, the city list and your first admin
npm run db:seed

# 4. Start the dev server
npm run dev
```

Open:

- Storefront: <http://localhost:3000>
- Admin panel: <http://localhost:3000/admin/login> (sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`)
- Component preview (development only): <http://localhost:3000/dev/ui>
- API health check: <http://localhost:3000/api/health>

`npm run db:seed` is safe to run again: it never overwrites settings an admin has changed, and it only creates the first admin when no admin exists yet.

---

## Testing on a phone

Most customers will use a phone, so check every page on a real one.

1. Connect the PC and the phone to the same network (your phone's hotspot works).
2. Find the PC's IP address: `hostname -I` (use the first address, for example `172.29.29.55`).
3. In `.env`, set `BETTER_AUTH_TRUSTED_ORIGINS=http://<PC-IP>:3000`. Without this, admin sign-in from the phone is refused as coming from an unknown site.
4. Start the server so the phone can reach it: `npm run dev:phone`
5. On the phone, open `http://<PC-IP>:3000` (note `http`, not `https`).

If it won't load, check the firewall (`sudo ufw allow 3000/tcp`). Use `dev:phone` only on networks you trust.

---

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server at <http://localhost:3000> |
| `npm run dev:phone` | Dev server reachable from other devices on your network |
| `npm run build` | Production build into `dist/` |
| `npm run start` | Run the production build |
| `npm run typecheck` | TypeScript check (`tsc --noEmit`) |
| `npm run lint` | Lint with oxlint (`vinext lint`) |
| `npm test` | Unit and API tests (Vitest) |
| `npm run test:watch` | Vitest in watch mode |
| `npm run test:e2e` | End-to-end tests (Playwright, Chrome, at 375 / 768 / 1280 px). Starts the dev server if one isn't running. |
| `npm run db:generate` | Create a migration after changing `server/db/schema/*` |
| `npm run db:migrate` | Apply pending migrations |
| `npm run db:seed` | Migrations + seed data (settings, cities, first admin) |
| `npm run worker` | Run due background jobs once (in production, cron runs it every minute) |

Better Auth schema (only after changing auth options or plugins):

```bash
npx auth generate --config server/auth/cli-config.ts --output server/db/schema/auth.ts --yes
npm run db:generate
```

Don't add `--adapter` to that command: it would bypass the Drizzle relations-v2 generator that Drizzle 1.0 needs.

---

## Folder structure

```
.
├── app/                         # Pages and route handlers (vinext App Router). No business rules here.
│   ├── (store)/                 # Storefront: home, /shop, /search, /[category], product pages, /cart, /order-received, /orders (detail, return), /account, /pages, /faqs, /contact
│   ├── (checkout)/              # Checkout and the JazzCash / Easypaisa pay page
│   ├── admin/                   # Admin panel: login/, (panel)/ dashboard, orders, returns, customers, blacklist, catalog, coupons, banners, home sections, pages, FAQs, messages, settings, team, activity log
│   ├── api/[[...route]]/        # Mounts the Hono API at /api
│   ├── uploads/[...key]/        # Serves uploaded files from UPLOADS_DIR
│   ├── dev/ui/                  # Component preview (returns 404 in production)
│   ├── not-found.tsx            # Branded 404 page
│   ├── layout.tsx, globals.css  # Root layout, design tokens (Tailwind @theme)
│   └── icon.svg                 # Favicon
├── server/                      # ALL business rules live here (NFR-15)
│   ├── app.ts                   # Hono app: middleware + routes; exports AppType for the RPC client
│   ├── routes/                  # Thin routers: validate → call a service → respond
│   ├── services/                # Business logic (catalog, stock, orders, returns, coupons, payments, notifications, settings, team …)
│   ├── auth/                    # Better Auth setup, roles and permissions, route/page guards
│   ├── db/                      # Drizzle client, schema/, migrations/, seed/
│   ├── lib/                     # env, error shape, validation, encryption, rate limiting
│   ├── payments/                # PaymentGateway interface + JazzCash and Easypaisa classes
│   ├── notify/                  # Email sender (Nodemailer SMTP) for notifications
│   ├── queue/                   # Queue interface + SQLite driver + job handlers
│   └── storage/                 # Storage interface + local disk driver
├── shared/                      # Code used by both server and browser: money, phone, settings, schemas
├── client/                      # Browser-side API clients (Hono RPC, Better Auth)
├── components/
│   ├── ui/                      # shadcn/ui components, added with `npx shadcn@latest add`
│   ├── store/                   # Storefront pieces (header, footer, mobile menu, home sections)
│   ├── admin/                   # Admin pieces (shell, forms, tables)
│   └── brand/                   # Zain Wear logo
├── i18n/                        # All user-facing text (English now; ready for Urdu later)
├── tests/
│   ├── unit/                    # Vitest: pure logic
│   ├── api/                     # Vitest: API routes against an in-memory database
│   ├── e2e/                     # Playwright: real browser at 375 / 768 / 1280 px
│   └── setup/                   # Test helpers (test database, sign-in helpers)
├── scripts/                     # migrate.ts, seed.ts
├── docs/                        # PLAN.md, PHASES.md, FRONTEND.md, TESTING.md
├── worker.ts                    # Background job runner
└── .claude/ , .agents/          # AI agent skills (see below)
```

Runtime data (the SQLite database and uploaded images) lives in `DATA_DIR` (default `./.data/`, gitignored). In production it must sit **outside** the deploy folder, so a redeploy never wipes it.

---

## Testing

Three layers, each with its own job:

| Layer | Tool | Covers |
| --- | --- | --- |
| Unit and API | **Vitest** (`npm test`) | Business rules: money, phone numbers, settings, roles, sign-in, rate limits, the activity log. API tests use a fresh in-memory SQLite database each time. |
| End-to-end | **Playwright** (`npm run test:e2e`) | Real user flows in Chrome at phone (375 px), tablet (768 px) and desktop (1280 px) sizes: no sideways scrolling, tap targets at least 44 px, no console errors. Admin tests sign in once in a setup step and reuse the session. |
| Manual browser check | **agent-browser** | At the end of each phase, someone walks through the phase's steps in a real browser at all three sizes and saves screenshots to `test-results/agent-browser/phase-NN/`. |

Every bug found gets a test so it can't come back. Before any upgrade of the pinned core packages, run the full suite.

> After pulling new code, run `npm run db:migrate` before starting the dev server: new phases add tables (for example Phase 16 adds `return_requests`, `return_request_items` and `refunds`).

> Sign-in is limited to 5 attempts per minute per IP address, in development too. If Playwright admin tests fail with "Too many sign-in attempts", wait a minute and run them again.

---

## How we work: phases

The project is built **one phase at a time** (see [`docs/PHASES.md`](docs/PHASES.md)):

1. Build only what the phase lists. Nothing from later phases, and nothing from "Not in v1".
2. Pass the **test gate**: typecheck, lint and all tests green (including earlier phases), plus the browser check at 375, 768 and 1280 px.
3. Write a **phase report**: FR IDs done, test results, screenshots, bugs found and fixed.
4. The owner checks it on a phone and approves; then it's committed and pushed.

Prompt used to start a phase with an AI agent:

```text
Do Phase N from docs/PHASES.md. Follow CLAUDE.md.
Stop at the test gate and give me the phase report.
```

---

## AI agent skills

This project is built with [Claude Code](https://claude.com/claude-code). Skills are packaged instructions the agent loads for specific jobs. They are committed in `.claude/skills/` and `.agents/skills/`, and pinned in `skills-lock.json`. Restore them with `npx skills@latest install`.

| Skill | Used for |
| --- | --- |
| **frontend-design** | Visual direction for every UI change. The Zain Wear brand is fixed: extend it, don't replace it. |
| **ui-styling** | Building UI with shadcn/ui and Tailwind: picking and composing components. |
| **design** | Brand assets (logo, banners, social images) when asked; not for screens. |
| **agent-browser** | Driving a real Chrome for the per-phase browser checks and screenshots. Needs the `agent-browser` CLI. |
| **Stitch skills** (`stitch-*`, `design-md`, `enhance-prompt`, `taste-design`, `shadcn-ui` …, in `.agents/skills/`) | Designing new screens in [Google Stitch](https://stitch.withgoogle.com) before any UI code is written, and turning those screens into components. See [`docs/FRONTEND.md`](docs/FRONTEND.md). |

When skills disagree, the order is: CLAUDE.md → frontend-design → ui-styling → design.

---

## Key conventions

The full list is in [`CLAUDE.md`](CLAUDE.md). The ones that matter most:

- **Business rules only on the server.** Prices, stock, coupons, delivery fees and order status are calculated in `server/services`. The browser shows what the server returns and never sends totals.
- **Money is stored as integer paisa** (`Rs. 1,499` is stored as `149900`) and formatted only for display.
- **Phone numbers** are stored as `+923XXXXXXXXX` and shown as `+92 3XX XXXXXXX`. Input like `0300-1234567` is accepted and normalized.
- **One error shape** for every API response: `{ error: { code, message, fields? } }`.
- **Icons:** one import per icon, `import Menu from "lucide-react/icons/menu"`. Never `from "lucide-react"`; the linter blocks it.
- **All user-facing text** goes through `t()` from `@/i18n`.
- **Colours** come from the tokens in `app/globals.css`; components never hard-code hex values.
- **Important admin actions** are written to the activity log with `logActivity()`.
- **Schema changes** only through new drizzle-kit migrations. Never edit an applied one.

---

## Admin access and roles

| Role | Can do |
| --- | --- |
| **Admin** | Everything, including the Team page (add, re-role and disable accounts) and the Activity log |
| **Staff** | Process orders and returns, add numbers to the blacklist, see stock. No sales figures, settings, reports, team or activity log. |
| **Customer** | No admin access. Customers can create a storefront account (phone verified by a WhatsApp code) to see their orders, addresses and wishlist, or check out as a guest. |

- There's no public sign-up. Admins create Admin and Staff accounts on the **Team** page.
- An admin can't change or disable their own account, and the store always keeps at least one active admin.
- Passwords are hashed with argon2id. Sessions use HTTP-only, SameSite=Lax cookies, and requests from other websites are refused.

---

## Deployment notes

Hosting is decided later (see the requirements doc). Either way:

- Build with `npm run build` and run with `npm run start`, or the standalone output.
- Set `DATA_DIR` (and optionally `DATABASE_PATH` / `UPLOADS_DIR`) to a folder **outside** the deploy folder, and back it up daily (NFR-14).
- Set strong `APP_ENCRYPTION_KEY` and `BETTER_AUTH_SECRET` values, set `APP_URL` / `BETTER_AUTH_URL` to the real https URL, and leave `BETTER_AUTH_TRUSTED_ORIGINS` empty.
- Run `npm run db:migrate` on each deploy, and `npm run worker` from cron every minute.
- `better-sqlite3` and `@node-rs/argon2` are native modules. Install dependencies on the server itself (`npm ci`), not by copying `node_modules` from another machine.

---

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `Cannot read properties of null (reading 'useContext')` in the browser | The dev dependency cache got mixed up. Stop the server, `rm -rf node_modules/.vite`, start it again, then hard-refresh (Ctrl+Shift+R). |
| Production pages fail with `jsxDEV is not a function` | `NODE_ENV` is set in `.env`. Remove it. |
| "Too many sign-in attempts" | Wait one minute. The limit is 5 per minute per IP. |
| Admin sign-in fails on a phone | Add the phone URL to `BETTER_AUTH_TRUSTED_ORIGINS` and restart the dev server. |
| Phone can't open the site | Use `npm run dev:phone`, `http://` (not https) and the current IP from `hostname -I`; check the firewall. |
| `Found another Vite dev process for this project` | A dev server is already running. Use it, or stop it first. |
| Playwright can't find a browser | Install Google Chrome. The config uses the installed Chrome instead of downloading one. |

---

## Roadmap

| Stage | Phases | Status |
| --- | --- | --- |
| **1. Catalog, cart, COD checkout, basic admin** | 0 Foundation · 1 Design and site shell · 2 Admin login and roles · 3 Products admin · 4 Storefront catalog · 5 Search · 6 Cart · 7 COD checkout · 8 Order management · 9 Dashboard, content, settings | Built (stage gate passed) |
| **2. Accounts and marketing** | 10 Customer accounts (WhatsApp OTP) · 11 Notifications · 12 Coupons · 13 Delivery zones | 10–12 built; 13 next |
| **3. Payments, courier, returns** | 14 JazzCash and Easypaisa · 15 Leopards Courier · 16 Returns, refunds, exchanges | 14 and 16 built; 15 next |
| **4. Launch** | 17 Reviews · 18 Reports and CSV · 19 SEO and analytics · 20 Launch hardening | Built; go-live checklist in `docs/LAUNCH.md` |

**Not in v1** (by design): multi-vendor, native apps, loyalty points and gift cards, chat bots, AI recommendations, multi-currency, full Urdu translation.

---

*Private project. All rights reserved.*

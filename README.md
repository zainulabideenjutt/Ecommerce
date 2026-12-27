# TotBay (`totbay.com`)

A mobile-first e-commerce store for Pakistan — creative toys, LED lamps, gifts, and everyday essentials delivered nationwide. Prices are in **PKR**, phone numbers use the **`+92`** format, and customers can pay **Cash on Delivery (COD)** with an open-parcel check policy, or online via **JazzCash** or **Easypaisa**.

The storefront and admin panel (`/admin`) run as a single full-stack application, deployed live at **[https://totbay.com](https://totbay.com)** on **Cloudflare Workers + SQLite-backed Durable Objects (`StoreDO`)**.

> **Current Status:** Live in production on Cloudflare Workers (`totbay.com`) with automated GitHub Actions deploy on push to `main`. Built features include catalog & variants, cart & COD checkout, order & return/refund management, customer accounts (WhatsApp OTP + Google sign-in), email (Resend) & WhatsApp Cloud API notifications, browser Web Push, coupons, delivery zones, JazzCash & Easypaisa, reviews, reports & CSV import/export, SEO/sitemap, and **GA4 + Meta Pixel + Server-Side Meta Conversions API (CAPI) + WhatsApp `Contact` tracking**. Remaining planned phase: Phase 15 (Leopards Courier API). See [Roadmap](#roadmap).

---

## Contents

- [Project documents](#project-documents)
- [Tech stack](#tech-stack)
- [Auto-deployment pipeline (GitHub → Cloudflare)](#auto-deployment-pipeline-github--cloudflare)
- [How product pictures & uploads are managed](#how-product-pictures--uploads-are-managed)
- [Analytics & Meta Ads tracking (Pixel + CAPI)](#analytics--meta-ads-tracking-pixel--capi)
- [Getting started (local development)](#getting-started-local-development)
- [Scripts](#scripts)
- [Folder structure](#folder-structure)
- [Testing](#testing)
- [Key conventions](#key-conventions)
- [Admin access and roles](#admin-access-and-roles)
- [Troubleshooting](#troubleshooting)
- [Roadmap](#roadmap)

---

## Project documents

| Document | Role |
| --- | --- |
| [`E-commerce Website — Functional Requirements (Pakistan).md`](E-commerce%20Website%20—%20Functional%20Requirements%20(Pakistan).md) | **Source of truth.** Every feature has an ID (`FR-*`, `NFR-*`). If the code and this document disagree, this document wins. |
| [`docs/PLAN.md`](docs/PLAN.md) | Technical plan: database tables, API endpoints, pages, and decisions **D1–D10** (WhatsApp instead of SMS, COD + JazzCash + Easypaisa only, etc.). |
| [`docs/PHASES.md`](docs/PHASES.md) | 21 incremental build phases (0–20), FR coverage, and test gates. |
| [`docs/CLOUDFLARE-DEPLOYMENT.md`](docs/CLOUDFLARE-DEPLOYMENT.md) | Production Cloudflare Workers + Durable Objects (`StoreDO`) architecture, secrets, R2 migration guide, backups, and Time Travel recovery. |
| [`docs/FRONTEND.md`](docs/FRONTEND.md) | UI/UX rules, design tokens, mobile-first breakpoints, and Stitch-first workflow. |
| [`docs/TESTING.md`](docs/TESTING.md) | Unit, API, Playwright E2E, and browser verification gates. |
| [`docs/LAUNCH.md`](docs/LAUNCH.md) | Production go-live verification checklist. |
| [`CLAUDE.md`](CLAUDE.md) / [`GEMINI.md`](GEMINI.md) | Working rules for AI coding agents and contributors. |
| [`.env.example`](.env.example) | Environment variables reference for local development. |

---

## Tech stack

All versions are pinned exactly (no `^` or `~`, enforced by `.npmrc`). Upgrade `vinext`, `shadcn`/`radix-ui`, and TanStack DB only after the checkout test suite passes (NFR-13).

| Layer | Choice | Version / Details |
| --- | --- | --- |
| Framework | [vinext](https://vinext.dev) (Next.js App Router on Vite), React | vinext 1.4.7 · React 19.3.1 · Vite 8.4.0 |
| Hosting & Runtime | **Cloudflare Workers + Durable Objects** (`StoreDO`) | `cf` 1.1.0 · `@cloudflare/vite-plugin` 2.0.3 · `nodejs_compat` |
| UI | [shadcn/ui](https://ui.shadcn.com) (Radix) + Tailwind CSS v4 + [Lucide](https://lucide.dev) icons | shadcn 4.23.1 · radix-ui 1.8.1 · Tailwind 4.3.5 |
| Forms & Tables | TanStack Form + Zod, TanStack Table | Form 1.33.6 · Table 9.3.1 · Zod 4.6.7 |
| Client Data | TanStack DB on TanStack Query (cart, wishlist) | DB 1.0.0-rc.1.6 · Query 5.108.4 |
| API | [Hono](https://hono.dev) mounted at `/api`, typed RPC client (`hc`) | Hono 4.13.23 |
| Auth | [Better Auth](https://www.better-auth.com) (email/password, WhatsApp OTP, Google OAuth, admin roles, Web Crypto PBKDF2-SHA256) | 1.7.29 |
| Database | Embedded SQLite inside `StoreDO` via [Drizzle ORM](https://orm.drizzle.team) (`drizzle-orm/durable-sqlite`) with interactive transactions | Drizzle 1.0.0-rc.6 |
| Background Jobs | `jobs` table (`SqliteQueue`) drained via `ctx.waitUntil` + Durable Object **Alarms** | No external cron server needed |
| Media & Storage | Browser WebP resize (`client/image-webp.ts`) + pure-JS validation + `Storage` interface (`DoKvStorage` active; `R2Storage` ready) | Served via `/uploads/[...key]` |
| Notifications | Resend HTTPS email (`server/notify/resend.ts`), Meta WhatsApp Cloud API, Browser Web Push (VAPID) | — |
| Ads & Analytics | GA4 + Meta Pixel (`client/analytics.ts`) + **Server-Side Meta CAPI** (`server/services/meta-capi.ts`, Graph API v27.0) | Pixel + CAPI `eventID` deduplication |
| Testing & Lint | Vitest (unit/API), Playwright (Chrome E2E at 375/768/1280 px), TypeScript, oxlint | Vitest 5.1.2 · Playwright 1.65.1 · TS 7.0.2 |

---

## Auto-deployment pipeline (GitHub → Cloudflare)

Every code push to the **`main`** branch automatically builds and deploys **`https://totbay.com`** via GitHub Actions ([`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)):

```text
git push origin main
  └─► GitHub Actions: "Deploy to Cloudflare Workers" (.github/workflows/deploy.yml)
        1. Checks CLOUDFLARE_API_TOKEN repo secret
        2. Installs pinned dependencies (npm ci)
        3. Generates Cloudflare Worker types (npx cf workers types)
        4. Runs app & worker TypeScript checks in parallel:
             • npm run typecheck
             • npx tsc -p worker/tsconfig.json --noEmit
        5. Builds & deploys with APP_URL=https://totbay.com:
             • npx cf deploy --force
        └─► Live on Cloudflare Workers (totbay.com & www.totbay.com)
```

### Important deployment notes

- **Skipped on docs/tests-only pushes:** `.github/workflows/deploy.yml` uses `paths-ignore` for `**/*.md`, `docs/**`, `tests/**`, `test-results/**`, `.agents/**`, `.claude/**`, `skills-lock.json`, and `.gitignore`. Pushing only documentation or test files does not trigger a redeploy; pushing any app, server, shared, client, component, or worker code triggers it automatically. You can also trigger a manual deploy anytime via **GitHub → Actions → Deploy to Cloudflare Workers → Run workflow** (`workflow_dispatch`).
- **Concurrency:** If a newer commit lands on `main` while an older deploy is still running, GitHub Actions cancels the older run automatically.
- **~5-minute Durable Object rollover:** Static assets (`/_next/static/*`) go live immediately at the edge, while an active `StoreDO` instance switches to the new bundle as soon as it hibernates (or within ~5 minutes).
- **Zero data loss & internal Worker ID:** Live orders, products, customers, settings, and uploaded images persist inside `StoreDO` across deploys. In `cloudflare.config.ts`, the Cloudflare Worker technical identifier is `name: "zainwear"` with Durable Object class `"StoreDO"` (`idFromName("main")`). **Never rename `"zainwear"` or `"StoreDO"` in `cloudflare.config.ts`** — doing so would bind traffic to an empty Durable Object and orphan live store data.
- **Schema migrations:** Whenever `server/db/schema/*` changes, generate a forward migration (`npm run db:generate`) and bump `BOOT_VERSION` in `worker/index.ts` before pushing to `main`. See [`docs/CLOUDFLARE-DEPLOYMENT.md`](docs/CLOUDFLARE-DEPLOYMENT.md) for full details.

---

## How product pictures & uploads are managed

TotBay runs on Cloudflare Workers (where native binaries like `sharp` cannot run), so image processing and storage follow a zero-native-binary pipeline:

```text
Admin / Customer Browser
  1. client/image-webp.ts resizes & encodes photos to WebP in-browser (createImageBitmap + canvas)
        │
        ▼  POST upload (multipart/form-data)
StoreDO (server/services/images.ts + server/lib/image-bytes.ts)
  2. Validates real image magic bytes & dimensions (max 15 MB/file, up to 12 photos/product)
  3. Saves original under originals/... in Storage & enqueues "image.process" job
        │
        ▼  Background job (ctx.waitUntil + DO Alarm)
  4. Writes responsive WebP variants to Storage:
       • Products:       products/<productId>/<id>-{320,640,1024}.webp
       • Categories:     categories/<id>-{320,640}.webp
       • Brands:         brands/<id>-320.webp
       • Banners:        banners/<id>-{640,1280,1920}.webp (mobile: {375,768})
       • Store Logo:     logos/<id>-{160,320}.webp
       • Size Guides:    size-guides/<id>-{480,960}.webp
       • Return/Review:  private/... (never publicly readable via /uploads)
        │
        ▼  GET /uploads/<key> (app/uploads/[...key]/route.ts → serveUpload())
Customer Browser
  5. Served same-origin with sniffed Content-Type, X-Content-Type-Options: nosniff,
     and Cache-Control: public, max-age=31536000, immutable
```

### Where uploaded images are stored

`worker/index.ts` selects the active `Storage` driver automatically:

| Environment | Active Driver | Where Bytes Live | Notes |
| --- | --- | --- | --- |
| **Production (Current)** | **`DoKvStorage`** (`server/storage/do-kv.ts`) | Inside `StoreDO` KV (`upload:<key>` in `__cf_kv`) | Works out of the box with zero extra setup; shares the **5 GB Free DO SQLite quota** (max 8 MB per entry). |
| **Production (Recommended Upgrade)** | **`R2Storage`** (`server/storage/r2.ts`) | Cloudflare R2 bucket (`UPLOADS` binding in `cloudflare.config.ts`) | Ready to enable (10 GB free storage, free egress, separate from DO SQLite quota). **Note:** existing `DoKvStorage` images are not auto-copied when switching to R2 — see Section 8 of [`docs/CLOUDFLARE-DEPLOYMENT.md`](docs/CLOUDFLARE-DEPLOYMENT.md). |
| **Local Development** | Local disk / in-memory | `.data/uploads/` (gitignored) | Outside build output so rebuilds never wipe media. |

- **Privacy protection:** Customer return photos and unapproved review photos are stored under `private/...`. `serveUpload()` in `server/storage/index.ts` strictly returns `404` for any public `/uploads/private/...` request; staff view return photos through authenticated admin routes only.
- **Image URLs in DB:** Product images store their base `storageKey` in `product_images` (`status: "pending" | "ready" | "failed"`), and `shared/images.ts` (`imageSources()`) builds the `<img src>` and `srcSet` (`/uploads/<key>-320.webp 320w, ...`).

---

## Analytics & Meta Ads tracking (Pixel + CAPI)

Configured directly in **Admin → Settings → Store → Analytics and ads tracking** (no code deploy needed to update IDs or tokens):

- **GA4 + Browser Meta Pixel (`client/analytics.ts`):** Loads on storefront and checkout pages only (`AdminAnalyticsGuard` disables tracking on `/admin`). Fires `PageView`, `ViewContent`, `AddToCart`, `InitiateCheckout`, `Contact` (WhatsApp clicks), and `Purchase` (once per completed order), and persists `?fbclid=...` into the first-party `_fbc` cookie.
- **Server-Side Meta Conversions API (`server/services/meta-capi.ts`):**
  - Access token is encrypted with **`APP_ENCRYPTION_KEY` (AES-256-GCM, `isSecret = true`)** and never sent to the storefront or public `/api/store/config`.
  - **Tamper-proof `Purchase` events (NFR-15):** Emitted **only on the server** when a COD order is placed (`server/services/orders.ts`) or an online payment is verified Paid / switched to COD (`server/services/payments.ts`), using `event_id = order.orderNumber` so Meta automatically deduplicates Browser Pixel + Server CAPI.
  - **Funnel & WhatsApp `Contact` relay:** `POST /api/store/meta-capi` relays `ViewContent`, `AddToCart`, `InitiateCheckout`, and `Contact` (PDP main WhatsApp button, mobile sticky WhatsApp button, product card WhatsApp button, floating WhatsApp FAB) with matching `eventID`, `_fbp`/`_fbc` cookies, `CF-Connecting-IP`, and SHA-256 hashed customer data. Client attempts to send `Purchase` are rejected (`422`).
  - **Test Event Code:** Optional `metaCapiTestCode` (e.g. `TEST12345`) can be set in Admin Settings while testing in Meta Events Manager → Test Events, then cleared before live ads.

---

## Getting started (local development)

### Prerequisites

- **Node.js `>=22.12`** and npm (`engines` in `package.json`)
- **Google Chrome** (used by Playwright E2E tests via `channel: "chrome"`)
- **Git**

### Setup

```bash
# 1. Clone and install exact pinned dependencies
git clone https://github.com/zainulabideenjutt/Ecommerce.git
cd Ecommerce
npm ci

# 2. Create your local environment file
cp .env.example .env
```

Set required values in `.env`:

| Variable | Purpose |
| --- | --- |
| `APP_ENCRYPTION_KEY` | `openssl rand -base64 32` — encrypts payment, WhatsApp, and Meta CAPI tokens stored in SQLite |
| `BETTER_AUTH_SECRET` | `openssl rand -base64 32` — signs session cookies |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | Initial admin account (password ≥ 10 chars) |
| `RESEND_API_KEY` / `MAIL_FROM` | Optional transactional email (logs to console if unset) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional Google Sign-In |
| `DATA_DIR` | Default `./.data` for local development |

> **Never set `NODE_ENV` in `.env`.** Vite manages it automatically; setting it breaks production builds.

```bash
# 3. Start the dev server
npm run dev
```

- Storefront: <http://localhost:3000>
- Admin panel: <http://localhost:3000/admin/login>
- API health check: <http://localhost:3000/api/health>

---

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Local Vite dev server at <http://localhost:3000> |
| `npm run dev:phone` | Dev server reachable on LAN (`0.0.0.0`) for real phone testing |
| `npm run build` | Production Cloudflare Workers + Vinext build |
| `npm run deploy` | Manual Cloudflare deploy (`APP_URL=https://totbay.com cf deploy`) |
| `npm run typecheck` | App TypeScript check (`tsc --noEmit`) |
| `npx tsc -p worker/tsconfig.json --noEmit` | Cloudflare Worker TypeScript check (also run in CI) |
| `npm run lint` | Lint with oxlint (`vinext lint`) |
| `npm test` | Run Vitest unit/API tests |
| `npm run test:e2e` | Playwright E2E tests (375 / 768 / 1280 px) |
| `npm run db:generate` | Generate a Drizzle migration after editing `server/db/schema/*` |
| `npm run db:migrate` | Apply migrations locally |
| `npm run db:seed` | Seed default settings, Pakistani cities, and first admin |

Better Auth schema regen (only after changing auth plugins/options):

```bash
npx auth generate --config server/auth/cli-config.ts --output server/db/schema/auth.ts --yes
npm run db:generate
```

---

## Folder structure

```text
.
├── .github/workflows/deploy.yml # Push-to-main CI/CD → Cloudflare Workers (totbay.com)
├── cloudflare.config.ts         # Worker config, domains (totbay.com), StoreDO & R2 bindings
├── worker/                      # Cloudflare Worker entrypoint (StoreDO, Alarms, Edge cache)
├── app/                         # Pages & route handlers (vinext App Router; UI only)
│   ├── (store)/                 # Storefront: home, /shop, /search, /[category]/[slug], /cart, /orders, /account
│   ├── (checkout)/              # Checkout & JazzCash/Easypaisa payment page
│   ├── admin/                   # Admin panel (/admin/login, dashboard, orders, products, settings, team …)
│   ├── api/[[...route]]/        # Mounts Hono API at /api
│   ├── uploads/[...key]/        # Serves stored images from DoKvStorage / R2Storage
│   └── layout.tsx, globals.css  # Root layout & Tailwind v4 design tokens
├── server/                      # ALL business rules live here (NFR-15)
│   ├── app.ts                   # Hono API middleware (CSRF, secureHeaders, bodyLimit) & routes
│   ├── routes/                  # Thin Zod-validated route handlers
│   ├── services/                # Business logic (orders, stock, pricing, payments, images, meta-capi, push …)
│   ├── auth/                    # Better Auth setup, roles, permissions, guards
│   ├── db/                      # Drizzle DO SQLite client, schema/, migrations/, seed/
│   ├── payments/                # PaymentGateway interface + JazzCash & Easypaisa
│   ├── notify/                  # Resend email & Meta WhatsApp Cloud API clients
│   ├── queue/                   # SqliteQueue + job handlers + ctx.waitUntil inline drain
│   └── storage/                 # Storage interface + DoKvStorage, R2Storage, LocalDiskStorage
├── shared/                      # Shared pure code & Zod schemas (money, phone, analytics, orders, settings)
├── client/                      # Browser API clients, cart/wishlist stores, analytics (GA4/Pixel/CAPI), WebP resizer
├── components/                  # ui/ (shadcn), store/, admin/, brand/ (TotBay logo)
├── i18n/                        # All UI strings via t()
├── tests/                       # Vitest (unit, api) & Playwright (e2e)
├── docs/                        # PLAN, PHASES, CLOUDFLARE-DEPLOYMENT, FRONTEND, TESTING, LAUNCH
└── video-studio/                # Gitignored local Remotion product ad video production studio
```

---

## Testing

| Layer | Command | Covers |
| --- | --- | --- |
| Typecheck (App + Worker) | `npm run typecheck` & `npx tsc -p worker/tsconfig.json --noEmit` | Full TypeScript safety across Next.js app, Hono API, and Cloudflare Worker |
| Lint | `npm run lint` | oxlint rules across all source files |
| Unit & API | `npm test` | Money, phone, analytics/Pixel/CAPI, stock, pricing, coupons, permissions, settings |
| End-to-End | `npm run test:e2e` | Real Chrome user journeys at 375 px, 768 px, and 1280 px |

---

## Key conventions

- **Business rules only on the server (NFR-15):** Prices, stock decrements, coupons, delivery fees, GST, COD rules, order transitions, and CAPI `Purchase` events run strictly in `server/services/`.
- **Money in integer paisa:** `Rs. 1,499` is stored as `149900` and formatted only for display.
- **Phones in `+923XXXXXXXXX`:** Inputs like `0326-1628244` are normalized server-side.
- **Encrypted secrets:** Payment keys, WhatsApp tokens, and Meta CAPI tokens are encrypted with AES-256-GCM (`APP_ENCRYPTION_KEY`) and never exposed to the client.
- **Single API error shape:** `{ error: { code, message, fields? } }`.
- **Icons:** One file per Lucide icon (`import Menu from "lucide-react/icons/menu"`).
- **UI strings:** Always through `t()` from `@/i18n`; colours only via tokens in `app/globals.css`.
- **Schema changes:** Forward Drizzle migrations only (`npm run db:generate`), never edit applied migrations.

---

## Admin access and roles

| Role | Access |
| --- | --- |
| **Admin** | Full access: products, orders, settings (store, delivery, payments, WhatsApp, Meta Pixel/CAPI), reports, team management, activity log |
| **Staff** | Process orders, returns, blacklist, inventory; no revenue reports, settings, team, or activity log |
| **Customer** | Storefront checkout (guest or signed-in via WhatsApp OTP / Google), order tracking, saved addresses, wishlist |

---

## Troubleshooting

| Problem | Fix |
| --- | --- |
| Changes pushed to `main` did not trigger deploy | Check `.github/workflows/deploy.yml` `paths-ignore` — pushes touching only `.md`, `docs/`, or `tests/` intentionally skip deploy. Trigger manually via GitHub Actions → *Run workflow* if needed. |
| Temporary 404 on `/_next/static/*` right after deploy | Normal during Cloudflare's ~5-minute `deferred` Durable Object rollover window. Wait ~5 minutes and hard-refresh. |
| Production build fails with `jsxDEV is not a function` | `NODE_ENV` is set in `.env` — remove it. |
| "Too many sign-in attempts" | Login is rate-limited to 5 attempts/minute per IP. Wait 1 minute. |
| Live Worker logs & DB backups | Use `npx cf observability tail --worker zainwear` and `npx cf durable-objects export --worker zainwear --class StoreDO --name main -o backup.sqlite`. |

---

## Roadmap

| Stage | Phases | Status |
| --- | --- | --- |
| **1. Core Store & Admin** | 0–9: Foundation, design shell, admin roles, products, catalog, search, cart, COD checkout, order management, dashboard & settings | ✅ Live |
| **2. Accounts & Marketing** | 10–13: Customer accounts (WhatsApp OTP), email/WhatsApp notifications, coupons, delivery zones | ✅ Live |
| **3. Payments, Courier & Returns** | 14 JazzCash & Easypaisa · 15 Leopards Courier · 16 Returns, refunds & exchanges | ✅ 14 & 16 Live · 🔜 15 Next |
| **4. Launch & Growth** | 17 Reviews · 18 Reports & CSV · 19 SEO, GA4, Meta Pixel + Server-Side CAPI · 20 Cloudflare Workers production hardening & CI/CD | ✅ Live on `totbay.com` |

---

*Private project — TotBay (`totbay.com`). All rights reserved.*

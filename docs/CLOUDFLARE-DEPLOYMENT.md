# Deploying TotBay (`totbay.com`) to Cloudflare Workers + SQLite Durable Objects

This guide covers deploying **TotBay (`https://totbay.com`)** to **Cloudflare Workers + SQLite-backed Durable Objects**, with automated GitHub Actions CI/CD on push to `main`, optional **Cloudflare R2** object storage, and **Resend** transactional email.

> **Important:** In Cloudflare, the live Worker's technical identifier is `"zainwear"` (binding `StoreDO`, ID `"main"`). **Never rename `"zainwear"` or `"StoreDO"` in `cloudflare.config.ts`** — doing so orphans the live SQLite database. Replace any `<PLACEHOLDER>` with your own values and never commit real secrets or credentials to Git.

---

## 0. Automated CI/CD Deployment (Push to `main` → Live `totbay.com`)

Production deployments are automated via [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml):

- **Trigger:** Every push to `main` that modifies application, server, worker, or config files automatically builds and deploys to **`https://totbay.com`** (pushes touching only `**/*.md`, `docs/**`, `tests/**`, `.agents/**`, `.claude/**`, or `skills-lock.json` are skipped via `paths-ignore`). Manual deploys are also available via **Actions → Deploy to Cloudflare Workers → Run workflow** (`workflow_dispatch`).
- **Required GitHub Actions Secret:** `CLOUDFLARE_API_TOKEN` (Repository Settings → Secrets and variables → Actions).
- **Pipeline steps:**
  1. Verify `CLOUDFLARE_API_TOKEN` is present
  2. `npm ci --prefer-offline --no-audit --no-fund` (Node.js 22)
  3. `npx cf workers types`
  4. Parallel typecheck: `npm run typecheck` & `npx tsc -p worker/tsconfig.json --noEmit`
  5. `npx cf deploy --force` with `APP_URL=https://totbay.com`
- **Concurrency:** Newer commits on `main` automatically cancel any older in-progress deploy (`cancel-in-progress: true`).

---

## 1. Architecture Overview & Why Durable Objects Fit

```text
Customer Browser
  │
  ├─► /_next/static/* ──► Cloudflare Edge Static Assets (ASSETS binding, bypasses Worker)
  │
  └─► /* (SSR pages, /api/*, /uploads/*)
        │
        ▼
  Cloudflare Worker ("zainwear" → totbay.com, worker/index.ts)
    ├─► Edge Cache API (caches.default) for unauthenticated GET:
    │     /api/store/config, /api/store/cities (60s TTL)
    └─► Global Singleton Durable Object: StoreDO
          idFromName("main"), locationHint: "apac"
          ├── Vinext + Hono + Better Auth request handler
          ├── Embedded SQLite database (drizzle-orm/durable-sqlite)
          ├── Background Job Queue (SqliteQueue + DO Alarms + ctx.waitUntil drain)
          └── Media Storage Driver:
                ├── R2Storage (UPLOADS R2 bucket, recommended for production)
                └── DoKvStorage fallback (ctx.storage KV inside StoreDO)
```

### Key components in this repository

- **`cloudflare.config.ts`**: Defines the Worker (`name: "zainwear"`, `entrypoint: "./worker/index.ts"`, `nodejs_compat`), edge static asset routing (`ASSETS`), the `STORE` Durable Object binding (`exportName: "StoreDO"`), SQLite backing (`exports.durableObject({ storage: "sqlite" })`), plaintext `env` bindings, and the optional `UPLOADS` R2 bucket binding.
- **`worker/index.ts`**:
  - Routes incoming requests to the single global `StoreDO` instance (`env.STORE.idFromName("main")` with `{ locationHint: "apac" }`).
  - Syncs Cloudflare environment bindings/secrets into `process.env` (`syncEnvVars`) so `server/lib/env.ts` and Better Auth work identically to Node.js.
  - Initializes Drizzle on Durable Object SQLite (`openDurableDatabase(ctx.storage)`), selects `R2Storage` or `DoKvStorage`, runs guarded migrations/seeders via `_boot_version`, and schedules Durable Object **Alarms** for background jobs (`SqliteQueue`).
- **`server/db/client.ts`**: Bundles all Drizzle SQL migrations via `import.meta.glob("./migrations/*/migration.sql")` and connects Drizzle (`drizzle-orm/durable-sqlite`) directly to `ctx.storage`.

### Comparison with the VPS + Tunnel Setup (`docs/DEPLOYMENT.md`)

| Aspect | Oracle VPS + Tunnel (`docs/DEPLOYMENT.md`) | Cloudflare Workers + `StoreDO` (This Guide) |
| --- | --- | --- |
| **Infrastructure to maintain** | Ubuntu VM, Node.js, `systemd`, `cron`, `cloudflared`, OS updates, idle-reclaim risk | Zero servers, zero cron jobs, zero tunnels (`cf deploy` only) |
| **Database & Transactions** | Local SQLite WAL file (`better-sqlite3`) | Embedded DO SQLite (`drizzle-orm/durable-sqlite`) |
| **Interactive Transactions** | Supported (`BEGIN IMMEDIATE`) | **Supported** (`transactionSync()` inside single-threaded DO — unlike **Cloudflare D1**, which lacks interactive transactions and cannot run the store's ~75 atomic checkout/stock/order transactions without rewriting ~500 queries) |
| **Background Jobs** | System cron running `npm run worker` every minute | **DO Alarms** (`StoreDO.alarm()`) + `ctx.waitUntil` inline drain (`drainSoon()`) |
| **Password Hashing & Images** | Native `@node-rs/argon2` + `sharp` | Pure Web Crypto PBKDF2-SHA256 (`server/lib/password.ts`) + browser-side WebP resizing (`client/image-webp.ts`) + pure-JS header/dimension parsing (`server/lib/image-bytes.ts`) |
| **Backups** | `npm run backup` + `rclone` to R2 | One-command live SQLite export (`cf durable-objects export`) + built-in 30-day DO SQLite Point-in-Time Recovery (PITR) |

---

## 2. Cloudflare Free Plan Limits & Important Constraints

### Workers & Durable Objects Free Plan Quotas

| Resource | Cloudflare Free Plan Limit | Notes for TotBay (`totbay.com`) |
| --- | --- | --- |
| **Worker Requests** | **100,000 / day** (resets 00:00 UTC) | Static `/_next/static/*` assets are excluded via `runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"]`, so JS/CSS chunks do **not** consume Worker or DO requests. |
| **DO Requests** | **100,000 / day** (HTTP + Alarms) | Edge caching on `/api/store/config` and `/api/store/cities` avoids waking `StoreDO` for repeated anonymous reads. |
| **DO Duration** | **13,000 GB-s / day** | `StoreDO` hibernates automatically when idle and consumes zero duration while hibernated. |
| **DO SQLite Row Reads** | **5 million / day** | Includes KV `get()`/`list()` reads (stored in hidden `__cf_kv` table). |
| **DO SQLite Row Writes** | **100,000 / day** | Includes KV `put()`/`delete()` writes and each `setAlarm()` call. |
| **DO SQLite Storage** | **5 GB total / account** | Shared across **all** SQL tables and any files stored in `DoKvStorage`. Moving uploads to R2 protects this 5 GB quota. |
| **CPU Time** | **10 ms** (front-door Worker) / **30 s default** (Durable Object) | The front-door Worker only checks `caches.default` and forwards to `StoreDO`; heavy SSR, auth hashing, and DB queries execute inside `StoreDO` (I/O wait does not count as CPU time). |
| **Memory (RAM)** | **128 MB** per isolate | JSON requests are capped at 1 MB in `server/app.ts` (`bodyLimit`), and images are resized client-side before upload (`client/image-webp.ts`). |
| **Static Assets** | **20,000 files / version** (max 25 MiB/file) | `precompress: false` keeps static asset count 3x smaller (see below). |

### DO SQLite Query Limits (Enforced by Platform & Handled in Code)

SQLite inside Durable Objects has stricter query limits than standalone `better-sqlite3`:

- **Maximum 100 bound parameters per query:** Large `IN (...)` lookups or batch inserts will fail if they exceed 100 parameters.
  - Handled via `chunk(items, 50)` in `server/db/client.ts` (used in `server/services/storefront-catalog.ts` and `server/services/delivery.ts`), and `CHUNK_SIZE = 10` in `seedSettings` (`server/db/seed/settings.ts`) and `seedCities` (`server/db/seed/cities.ts`).
- **Maximum 50 UTF-8 bytes in a `LIKE` or `GLOB` pattern:** Passing a long search term directly into `LIKE` throws a SQLite error in DO.
  - Handled via `likePattern()` and `clampLikeTerm()` in `server/db/client.ts`, which safely clamp UTF-8 byte length to 48–49 bytes (preserving surrogate pairs and trailing backslashes for `ESCAPE '\'`).
- **Maximum 8 MB combined key/value or row size**, **100 columns per table**, **100 KB SQL statement length**, **32 arguments per SQL function**.

### Why `precompress: false` and `PUBLIC_CACHE_PATHS` Matter

1. **`vinext({ precompress: false })` in `vite.config.ts`:** Cloudflare's CDN automatically compresses static assets (Brotli/Gzip) at the edge. Precompressing at build time would emit `.br`, `.gz`, and `.zst` copies of every asset, multiplying asset count toward the 20,000-file Free tier limit for zero gain.
2. **`PUBLIC_CACHE_PATHS` in `worker/index.ts`:**
   ```ts
   const PUBLIC_CACHE_PATHS = new Set(["/api/store/config", "/api/store/cities"]);
   ```
   Only unauthenticated `GET` requests (no `cookie` and no `authorization` header) to `/api/store/config` and `/api/store/cities` (which return `Cache-Control: public, max-age=60` in `server/routes/store.ts`) are served from Cloudflare's Edge Cache (`caches.default`). Personalized SSR HTML, customer carts, checkout responses, `/api/me/*`, `/api/admin/*`, and `/api/auth/*` bypass edge caching completely so one customer never sees another customer's session or cart.

---

## 3. Database & Media Data Persistence (Read Carefully Before Updating)

This section explains how your live store data survives deployments and how to perform code and schema updates with **zero data loss**.

### 3.1 How `StoreDO` SQLite Persists Across Code Deployments

- Your entire database (`orders`, `order_items`, `products`, `product_variants`, `categories`, `user`, `settings`, `coupons`, `reviews`, `jobs`, etc.) lives inside the durable storage of the singleton `StoreDO` instance addressed by:
  - Worker name: `"zainwear"` (`cloudflare.config.ts`)
  - Exported DO class: `"StoreDO"` (`cloudflare.config.ts` & `worker/index.ts`)
  - Object ID: `env.STORE.idFromName("main")` (`worker/index.ts`)
- When you run `cf deploy`, Cloudflare uploads a new Worker JavaScript bundle and a new set of static `ASSETS`. **It does NOT reset, recreate, or erase `StoreDO` SQLite tables or `ctx.storage` KV keys.**
- All existing orders, products, categories, customers, sessions, and admin settings remain intact across every deployment.

### 3.2 How `_boot_version` Guards Migrations & Seeders

Inside `StoreDO`'s constructor (`worker/index.ts`), `ctx.blockConcurrencyWhile(...)` checks a persistent KV marker named `"_boot_version"` against the constant `BOOT_VERSION` (currently `"20261215-prod-v4-push"`):

```ts
const bootVersion = await ctx.storage.get<string>("_boot_version");
if (bootVersion !== BOOT_VERSION) {
  runMigrations(db);
  seedSettings(db);
  seedCities(db);
  seedAttributes(db);
  seedHomeSections(db);
  seedSystemPages(db);
  seedFaqs(db);
  seedNotificationTemplates(db);
  await seedFirstAdmin(db);
  await ctx.storage.put("_boot_version", BOOT_VERSION);
  ...
}
```

- **When `bootVersion === BOOT_VERSION`:** `StoreDO` skips `runMigrations(db)` and the bulk seeders for fast cold starts. It only checks `"_admin_seeded"` so that if you initially deployed without `ADMIN_EMAIL`/`ADMIN_PASSWORD` and added those secrets later, `seedFirstAdmin(db)` still runs once if no admin exists.
- **When `bootVersion !== BOOT_VERSION`:** `StoreDO` runs `runMigrations(db)` and all 8 seeders, then writes the new `BOOT_VERSION` to `"_boot_version"`.

#### When to leave `BOOT_VERSION` untouched vs. when to bump it

- **Leave `BOOT_VERSION` untouched** for all normal code updates (UI changes, bug fixes, API/service changes, updating env vars/secrets, attaching R2 or custom domains).
- **Bump `BOOT_VERSION`** (for example, `"20261213-prod-v1"` -> `"20261220-prod-v2"`) **ONLY when** you add a new Drizzle migration under `server/db/migrations/`, add or update seed defaults, or intentionally need boot initialization to re-run on the next deploy.

#### Why bumping `BOOT_VERSION` will not overwrite your live store data

- `runMigrations(db)` calls Drizzle's `migrate()` (`drizzle-orm/durable-sqlite/migrator`), which tracks applied migrations in `__drizzle_migrations` and **only executes unapplied migrations**.
- Every seeder is strictly idempotent:
  - `seedSettings`, `seedCities`, and `seedHomeSections` use `.onConflictDoNothing()` — admin edits to store settings, delivery fees, or cities are never overwritten.
  - `seedAttributes` skips any attribute whose `slug` already exists.
  - `seedFaqs` skips completely if the `faqs` table has at least 1 row (`count() > 0`).
  - `seedNotificationTemplates` inserts only missing `(event, channel)` templates.
  - `seedSystemPages` inserts missing pages and only refreshes untouched drafts (`existing.updatedAt === existing.createdAt`); once edited in Admin, a page is never overwritten.
  - `seedFirstAdmin` exits immediately if any user with `role = "admin"` already exists.

### 3.3 Safe Schema Migration Workflow

Whenever you modify `server/db/schema/*.ts`:

1. **Generate a new forward migration:**
   ```bash
   npm run db:generate
   ```
   This creates a new timestamped folder under `server/db/migrations/<YYYYMMDDHHMMSS>_<name>/migration.sql`.
2. **Review the generated SQL carefully:**
   - Open the new `migration.sql` and confirm it only adds or alters what you intended (check for unexpected `DROP TABLE` or `DROP COLUMN` statements if Drizzle detects a table rebuild).
   - Note: `server/db/client.ts` eagerly bundles all `./migrations/*/migration.sql` files via `import.meta.glob` and automatically converts `PRAGMA foreign_keys=OFF/ON` into `PRAGMA defer_foreign_keys=ON/OFF` because DO SQLite executes migrations inside `transactionSync()`.
3. **Bump `BOOT_VERSION`** in `worker/index.ts` (e.g., to a new date/version string) so `StoreDO` runs `runMigrations(db)` on first boot after deploy.
4. **Typecheck and test before deploying:**
   ```bash
   npm run typecheck
   npx tsc -p worker/tsconfig.json --noEmit
   ```
5. **Deploy:**
   ```bash
   APP_URL=https://<YOUR_PUBLIC_HOST> ./node_modules/.bin/cf deploy
   ```

> **CRITICAL — Operations That Cause Data Loss (NEVER DO THESE IN PRODUCTION):**
> 1. **NEVER edit or delete an already-applied migration** under `server/db/migrations/`. Always create a new forward migration instead.
> 2. **NEVER execute `DROP TABLE`, `TRUNCATE`, or `DELETE` resets** in a production migration.
> 3. **NEVER rename** `worker.name` (`"zainwear"`), `STORE.exportName` (`"StoreDO"`), `exports.StoreDO`, or `env.STORE.idFromName("main")` without a dedicated Cloudflare Durable Object migration plan — changing any of those binds traffic to a brand-new empty DO instance and **orphans all existing orders, products, customers, and settings**.
> 4. **NEVER run `cf workers delete zainwear`** — deleting the Worker permanently deletes its Durable Object namespace and all embedded SQLite/KV data.
> 5. **NEVER lose or rotate `APP_ENCRYPTION_KEY`** without re-encrypting stored secrets — payment gateway keys, courier credentials, and WhatsApp tokens encrypted in SQLite become unreadable without the original key.

### 3.4 Image & Media Persistence (`DoKvStorage` vs. Cloudflare R2)

- **Default fallback (`DoKvStorage`):** When `UPLOADS` is commented out in `cloudflare.config.ts`, `worker/index.ts` selects `DoKvStorage(ctx.storage)` (`server/storage/do-kv.ts`), saving files under `upload:<key>` inside `StoreDO`'s KV storage (`__cf_kv`).
  - Works out of the box with zero extra setup, **but** every file eats into your **5 GB Free DO SQLite quota**, every upload/serve counts against DO SQLite row reads/writes, and KV entries are limited to **8 MB** combined key+value size.
- **Recommended production driver (`R2Storage`):** When `UPLOADS` is bound in `cloudflare.config.ts`, `worker/index.ts` uses `R2Storage` (`server/storage/r2.ts`).
  - Cloudflare R2 Free tier gives **10 GB-month storage**, **1 million Class A operations/month**, **10 million Class B operations/month**, and **free egress**, completely separate from your 5 GB DO SQLite database quota.

> **Important Migration Caveat (`DoKvStorage` -> `R2Storage`):**
> `worker/index.ts` uses **one** active storage driver at a time (`env.UPLOADS ? new R2Storage(...) : new DoKvStorage(...)`). Any photos already uploaded while `DoKvStorage` was active remain inside `StoreDO`'s KV storage and are **not automatically copied to R2** when you enable `UPLOADS`. If you enable R2 after uploading images to `DoKvStorage`, previously uploaded `/uploads/...` URLs will return `404` unless you migrate those objects into R2. **Enable R2 (Section 8) before uploading your live catalog** whenever possible.

---

## 4. Prerequisites & One-Time Setup

### Requirements

- **Node.js `>=22.12`** (matches `engines.node` in `package.json`)
- **`openssl`** (available on Linux/macOS or Git Bash on Windows, to generate 32-byte base64 secrets)
- A **Cloudflare account** (Free plan)

### 1. Install dependencies & authenticate `cf`

This repository pins `cf` (`v1.1.0`) in `devDependencies`, so you can run `./node_modules/.bin/cf` (or `npx cf`) directly without a global install:

```bash
npm install
./node_modules/.bin/cf auth login
./node_modules/.bin/cf auth whoami
```

### 2. Update `cloudflare.config.ts` for your account

Edit `cloudflare.config.ts` and replace the account ID and URLs with your own values:

```ts
export default defineConfig({
  accountId: "<YOUR_CLOUDFLARE_ACCOUNT_ID>",
  worker: defineWorker({
    name: "zainwear",
    entrypoint: "./worker/index.ts",
    compatibilityDate: "2026-12-01",
    compatibilityFlags: ["nodejs_compat"],
    workersDev: true,
    // ...
    env: {
      ASSETS: bindings.assets(),
      STORE: bindings.durableObject({
        worker: "zainwear",
        exportName: "StoreDO",
      }),
      // Uncomment after creating your R2 bucket (Section 8):
      // UPLOADS: bindings.r2({ bucketName: "zainwear-uploads" }),
      APP_URL: bindings.text("https://totbay.com"),
      BETTER_AUTH_URL: bindings.text("https://totbay.com"),
      CLIENT_IP_HEADER: bindings.text("cf-connecting-ip"),
      MAIL_FROM: bindings.text("TotBay <info@totbay.com>"),
    },
    exports: {
      StoreDO: exports.durableObject({
        storage: "sqlite",
      }),
    },
  }),
});
```

- Find `<YOUR_CLOUDFLARE_ACCOUNT_ID>` in the Cloudflare Dashboard (**Workers & Pages → Overview**) or with `./node_modules/.bin/cf accounts list`.
- Find `<YOUR_WORKERS_SUBDOMAIN>` in **Workers & Pages → Overview** (your `*.workers.dev` subdomain).
- Do **not** change `name: "zainwear"`, `exportName: "StoreDO"`, or `exports.StoreDO` once deployed in production.
- Generate/refresh Worker binding types if you modify `cloudflare.config.ts`:
  ```bash
  ./node_modules/.bin/cf workers types
  ```

---

## 5. Environment Variables vs. Secrets

### Plaintext Variables (`cloudflare.config.ts`)

Non-sensitive configuration lives in `worker.env` inside `cloudflare.config.ts` using `bindings.text(...)`:

| Variable | Value | Purpose |
| --- | --- | --- |
| `APP_URL` | `https://totbay.com` | Canonical public URL used for absolute links, CORS/CSP, and guest/payment redirects |
| `BETTER_AUTH_URL` | Must match `APP_URL` (`https://totbay.com`) | Base URL for Better Auth cookies, CSRF origin validation (`trustedOrigins()`), and OAuth callbacks |
| `CLIENT_IP_HEADER` | `cf-connecting-ip` | Reads Cloudflare's verified client IP header for rate limiting login, OTP, checkout, order lookup, contact forms, and Meta CAPI `client_ip_address` |
| `MAIL_FROM` | `"TotBay <info@totbay.com>"` | `From` header passed to Resend |
| `R2_PUBLIC_URL` | *(Optional)* Custom public R2 base URL | Only needed if serving R2 assets from a separate public bucket domain (see Section 8 CSP note) |

> Never set `NODE_ENV` in `cloudflare.config.ts` or secrets. Vite sets `NODE_ENV` automatically during builds, and `syncEnvVars` in `worker/index.ts` explicitly skips `NODE_ENV`.

### Worker Secrets (Encrypted, Never Committed)

Never put secrets in `cloudflare.config.ts` or `.env` committed to Git. Set them as encrypted Cloudflare Worker secrets:

| Secret | Required? | Purpose |
| --- | --- | --- |
| `BETTER_AUTH_SECRET` | **Required** | 32-byte random secret (`openssl rand -base64 32`) used by Better Auth to sign session cookies |
| `APP_ENCRYPTION_KEY` | **Required** | 32-byte base64 key (`openssl rand -base64 32`) used for AES-256-GCM encryption of payment gateway keys, courier credentials, WhatsApp tokens, and Meta CAPI access tokens in SQLite, plus signing guest order tokens. **Save a copy in your password manager!** |
| `ADMIN_EMAIL` | **Required (first boot)** | Email address for the initial admin user (e.g., `admin@example.com`) |
| `ADMIN_PASSWORD` | **Required (first boot)** | Initial admin password (`>= 10` characters, e.g., `<STRONG_PASSWORD>`). Change via Admin after first login. |
| `ADMIN_NAME` | Recommended | Display name for the first admin (defaults to `"Store admin"`) |
| `RESEND_API_KEY` | Optional (recommended) | API key from Resend for real transactional emails; when unset, emails are logged only |
| `GOOGLE_CLIENT_ID` | Optional | Enables Google Sign-In when paired with `GOOGLE_CLIENT_SECRET` |
| `GOOGLE_CLIENT_SECRET` | Optional | Enables Google Sign-In when paired with `GOOGLE_CLIENT_ID` |

#### How `syncEnvVars` and `seedFirstAdmin` use these values

On every `StoreDO` startup, alarm, and fetch (`worker/index.ts`), `syncEnvVars(env)` copies all string bindings and secrets from Cloudflare's runtime `env` into `process.env` and resets `server/lib/env.ts`'s cached config. When no admin user exists yet, `seedFirstAdmin(db)` reads `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `ADMIN_NAME` from `process.env` and creates the first admin account once.

#### Generating secrets & setting them via `cf` CLI

Note that `cf` v1.1.0 uses `cf workers secrets ...` (there is no top-level `cf secret` command).

**1. Generate two independent 32-byte secrets:**
```bash
openssl rand -base64 32    # -> use for BETTER_AUTH_SECRET
openssl rand -base64 32    # -> use for APP_ENCRYPTION_KEY (save in password manager!)
```

**2. Set secrets individually (interactive prompt masks input):**
```bash
./node_modules/.bin/cf workers secrets update BETTER_AUTH_SECRET --worker zainwear
./node_modules/.bin/cf workers secrets update APP_ENCRYPTION_KEY --worker zainwear
./node_modules/.bin/cf workers secrets update ADMIN_EMAIL --worker zainwear
./node_modules/.bin/cf workers secrets update ADMIN_PASSWORD --worker zainwear
./node_modules/.bin/cf workers secrets update ADMIN_NAME --worker zainwear
```

Or non-interactively via stdin (`--type secret_text`, avoids leaking values in shell history if piped from a generator or file):
```bash
printf '%s' "<GENERATED_32_BYTE_BASE64_SECRET>" | ./node_modules/.bin/cf workers secrets update BETTER_AUTH_SECRET --worker zainwear --type secret_text
```

**3. Or upload all secrets at once during deploy using `--secrets-file`:**

Create a temporary, gitignored `.dev.vars` (or temporary file outside the repo, deleted immediately afterward):
```ini
BETTER_AUTH_SECRET=<FIRST_32_BYTE_BASE64_SECRET>
APP_ENCRYPTION_KEY=<SECOND_32_BYTE_BASE64_SECRET>
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=<STRONG_PASSWORD>
ADMIN_NAME="Store Admin"
RESEND_API_KEY=<OPTIONAL_RESEND_API_KEY>
```

Then deploy with `--secrets-file`:
```bash
APP_URL=https://zainwear.<YOUR_WORKERS_SUBDOMAIN>.workers.dev ./node_modules/.bin/cf deploy --secrets-file .dev.vars
rm .dev.vars
```

**4. Verify secret names bound to the Worker (values remain hidden):**
```bash
./node_modules/.bin/cf workers secrets list --worker zainwear
```

*(For first-time setup without `--secrets-file`, deploy the Worker once first so the script exists in Cloudflare, then upload secrets with `cf workers secrets update`, or pass `--secrets-file` directly on your first `cf deploy`.)*

---

## 6. First Deploy & Safe Routine Code Updates (Zero Data Loss)

### Step 1: Run Both Typechecks Locally

Because `tsconfig.json` excludes the `worker/` directory, always run **both** typechecks before deploying:

```bash
npm run typecheck
npx tsc -p worker/tsconfig.json --noEmit
```

*(Optionally run `npm test` to verify unit/API tests.)*

### Step 2: Verify Auth & Deploy

Make sure `APP_URL` in your shell environment matches your target HTTPS URL (`next.config.ts` reads `process.env.APP_URL` at build time to include HTTPS `upgrade-insecure-requests` and `Strict-Transport-Security` headers):

```bash
./node_modules/.bin/cf auth whoami
APP_URL=https://zainwear.<YOUR_WORKERS_SUBDOMAIN>.workers.dev ./node_modules/.bin/cf deploy
```

> **Note about `npm run deploy` in `package.json`:** `package.json` defines `"deploy": "APP_URL=${APP_URL:-...} cf deploy"` with a default fallback URL. Always pass your own `APP_URL=https://...` explicitly on the command line (or update `package.json` on your fork) so build-time security headers match your real URL.

### Step 3: Wait for the ~5-Minute Durable Object Rollover Window

By default, `cf deploy` updates Durable Objects using **`deferred`** code updates with a **300-second (5-minute) maximum delay**:

- **Static `ASSETS`** (`/_next/static/*`) from the new build are live **immediately** at Cloudflare's edge.
- **An active `StoreDO` instance** keeps running its **previous** code version until it hibernates (becomes idle) or up to **~5 minutes** (`300s`) pass, at which point Cloudflare resets the DO onto the new bundle.
- **What happens if you test immediately:** During those ~5 minutes, the old active `StoreDO` may emit SSR HTML referencing old hashed JS/CSS chunk filenames while edge `ASSETS` already points to the new build's filenames, resulting in temporary `404` errors on `/_next/static/*` chunks or hydration mismatches.
- **Recommendation:** Wait **~5 minutes** after every `cf deploy` (or wait for traffic to idle so `StoreDO` hibernates) before running post-deploy verification on the live site.
- *(Advanced option)*: If you ever need an emergency instant cutover and accept aborting any in-flight DO requests, `cf deploy` supports `--durable-objects-code-update-mode immediate`.

### Routine Code Updates Checklist (Zero Data Loss)

- **Code-only updates** (UI, components, API/services, styling):
  1. Leave `BOOT_VERSION` in `worker/index.ts` unchanged.
  2. Run `npm run typecheck && npx tsc -p worker/tsconfig.json --noEmit`.
  3. Run `APP_URL=https://<YOUR_PUBLIC_HOST> ./node_modules/.bin/cf deploy`.
  4. Wait ~5 minutes for DO rollover, then smoke-test.
- **Updates with schema changes** (`server/db/schema/*.ts`):
  1. Follow **Section 3.3** (`npm run db:generate` -> inspect SQL -> bump `BOOT_VERSION`).
  2. Typecheck -> `cf deploy` -> wait ~5 minutes -> verify `/api/health` and new tables/columns.

---

## 7. Connecting a Custom Domain

1. **Onboard your domain to Cloudflare Free DNS:**
   - In the [Cloudflare Dashboard](https://dash.cloudflare.com), choose **Onboard a domain** (Free plan).
   - Verify any existing email records (`MX`, `TXT` SPF/DKIM/DMARC) are preserved.
   - Update the nameservers at your domain registrar to the two nameservers Cloudflare assigns, and wait until the domain status shows **Active**.
2. **Attach the Custom Domain to your Worker:**
   - Open **Workers & Pages** → select **`zainwear`** → **Settings** → **Domains & Routes** → **Add** → **Custom Domain**.
   - Enter `example.com` (and optionally `www.example.com`) and select **Add Custom Domain**.
   - *Make sure there is no conflicting `A`, `AAAA`, or `CNAME` record for that hostname in DNS first; Cloudflare automatically creates the Worker DNS binding and SSL certificate.*
   - *(Optional)* Add a Redirect Rule (**Rules → Redirect Rules**) to redirect `www.example.com` to `example.com` so customers and search engines use one canonical host.
3. **Update `cloudflare.config.ts`:**
   - Update `APP_URL` and `BETTER_AUTH_URL` to `https://example.com` (no trailing slash).
   - Update `MAIL_FROM` to your domain email (e.g., `"TotBay <info@totbay.com>"`) once verified in Resend.
   - Optionally set `workersDev: false` so visitors cannot bypass your custom domain via `*.workers.dev`.
4. **Update Google OAuth (if enabled):**
   - In Google Cloud Console → Credentials → your OAuth 2.0 Client → **Authorized redirect URIs**, add:
     `https://example.com/api/auth/callback/google`
5. **Redeploy with the new `APP_URL`:**
   ```bash
   APP_URL=https://example.com ./node_modules/.bin/cf deploy
   ```
   Wait ~5 minutes for DO rollover.
6. **Recommended Cloudflare Zone settings (Free plan):**
   - **SSL/TLS → Edge Certificates → Always Use HTTPS**: **On**
   - **Security → Settings → Email Address Obfuscation**: **Off** (enabled by default; rewriting email addresses in SSR HTML can trigger React hydration errors)
   - **Security → Settings → Bot Fight Mode**: **Off** (can challenge automated payment gateway callbacks to `/api/payments/*/return`)

---

## 8. Enabling Cloudflare R2 (Production Image Storage)

Enable R2 **before** uploading your production product catalog so images never consume your 5 GB DO SQLite storage quota.

1. **Enable R2 in Cloudflare Dashboard:**
   - Open **R2 Object Storage** in the Cloudflare Dashboard and complete onboarding (Cloudflare requires a payment method on file even though the Free tier includes **10 GB-month storage**, **1M Class A writes/month**, **10M Class B reads/month**, and **zero egress fees**).
2. **Create the uploads bucket** (Dashboard or `cf` CLI, choosing APAC location near Pakistan):
   ```bash
   ./node_modules/.bin/cf r2 buckets create zainwear-uploads --location-hint apac
   ```
3. **Bind `UPLOADS` in `cloudflare.config.ts`:**
   Uncomment line 26 under `worker.env`:
   ```ts
   UPLOADS: bindings.r2({ bucketName: "zainwear-uploads" }),
   ```
4. **How image processing works without `sharp`:**
   - All admin and customer upload forms (`components/admin/**`, `components/store/**`) automatically resize and convert photos to **WebP in the browser** via `prepareUploadImage()` (`client/image-webp.ts`) using `createImageBitmap` and `<canvas>.toBlob("image/webp")`.
   - On the server, `server/lib/image-bytes.ts` verifies actual image magic bytes (`detectImageType`) and reads dimensions (`readImageDimensions`) in pure JS, and `server/services/images.ts` (`image.process`) stores the WebP variants into `R2Storage`. No `sharp` binary is required.
5. **Image URLs & `R2_PUBLIC_URL`:**
   - **Default (recommended, `R2_PUBLIC_URL` unset):** `R2Storage.url(key)` returns `/uploads/<key>`, served same-origin by `app/uploads/[...key]/route.ts` -> `serveUpload()` with `Cache-Control: public, max-age=31536000, immutable` and `X-Content-Type-Options: nosniff`. This works cleanly with `next.config.ts`'s strict CSP (`img-src 'self' data: blob: ...`).
   - **Optional `R2_PUBLIC_URL`:** If you bind a separate public domain to your R2 bucket (e.g., `https://img.example.com`) and set `R2_PUBLIC_URL`, remember to also add `https://img.example.com` to `img-src` in `next.config.ts` and rebuild/deploy, otherwise the browser's CSP will block cross-origin product images.
6. **Redeploy:**
   ```bash
   APP_URL=https://<YOUR_PUBLIC_HOST> ./node_modules/.bin/cf deploy
   ```

*(Reminder from Section 3.4: existing files previously uploaded to `DoKvStorage` are not auto-migrated into R2.)*

---

## 9. Transactional Email (Resend) & WhatsApp Cloud API

### Transactional Email (Resend)

Cloudflare Workers cannot open raw outbound TCP sockets for SMTP (`server/notify/smtp.ts`), so `server/services/whatsapp.ts` uses **`ResendEmailProvider`** (`server/notify/resend.ts`) over HTTPS (`https://api.resend.com/emails`) whenever `RESEND_API_KEY` is present.

- **Resend Free tier:** **100 emails/day**, **3,000 emails/month**.
- **Setup:**
  1. Sign up at [resend.com](https://resend.com), add your custom domain, and add Resend's verification `TXT`/`MX`/`CNAME` records in Cloudflare DNS as **DNS only** (grey cloud, unproxied).
  2. Create a Resend API key and set it as a Worker secret:
     ```bash
     printf '%s' "<YOUR_RESEND_API_KEY>" | ./node_modules/.bin/cf workers secrets update RESEND_API_KEY --worker zainwear --type secret_text
     ```
  3. Update `MAIL_FROM` in `cloudflare.config.ts` to your verified domain sender (e.g., `"TotBay <info@totbay.com>"`) and redeploy.
- **Fallback behavior:** While `RESEND_API_KEY` is unset, `ConsoleEmailProvider` logs emails to Worker logs (`cf observability tail`). With `onboarding@resend.dev`, Resend only delivers to your own Resend account email until you verify a domain.

### WhatsApp Cloud API (OTP & Order Updates)

No extra Worker secrets or packages are needed for WhatsApp:

1. Sign in to **`/admin/login`** on your live site.
2. Navigate to **Admin → Settings → Notifications**, and click **Connect WhatsApp** (`/admin/settings/notifications/whatsapp`).
3. Enter your Meta WhatsApp **Phone Number ID**, **WhatsApp Business Account ID**, and **Access Token**, then click **Connect**.
   - Credentials are encrypted with `APP_ENCRYPTION_KEY` (AES-256-GCM) and stored in DO SQLite.
4. Submit/sync your WhatsApp templates from the same page, wait for Meta approval, enable WhatsApp sending, and use **Send test message** to verify delivery.

---

## 10. Backups, Recovery & 30-Day Time Travel

### Live SQLite Database Export (Recommended Routine Backup)

Download a full, consistent `.sqlite` snapshot of `StoreDO` **without waking or interrupting the running Durable Object**:

```bash
./node_modules/.bin/cf durable-objects export \
  --worker zainwear \
  --class StoreDO \
  --name main \
  -o "zainwear-backup-$(date +%F).sqlite"
```

Verify the backup file locally with `sqlite3`:

```bash
sqlite3 "zainwear-backup-$(date +%F).sqlite" "PRAGMA integrity_check;"
```

Store exported `.sqlite` backups securely alongside your saved `APP_ENCRYPTION_KEY` (and back up your R2 bucket independently if using R2). You can also inspect live DO SQLite tables in the Cloudflare Dashboard via **Workers & Pages → Durable Objects → Data Studio**.

### Built-in 30-Day Point-in-Time Recovery (DO Time Travel)

Every SQLite-backed Durable Object (`StoreDO`) automatically keeps a continuous change log allowing point-in-time recovery (PITR) to **any timestamp within the past 30 days**, covering both SQLite tables and `ctx.storage` KV state:

- **How DO PITR differs from D1:** Unlike D1 (which exposes `cf d1 time-travel restore` directly in the CLI), Durable Object SQLite PITR is invoked via the Durable Object Storage API (`ctx.storage.getBookmarkForTime(timestamp)`, `ctx.storage.getCurrentBookmark()`, `ctx.storage.onNextSessionRestoreBookmark(bookmark)`, followed by `ctx.abort()`).
- **Operational note:** `worker/index.ts` does not expose a built-in HTTP/CLI Time Travel restore endpoint by default (for safety). If you ever need to roll back `StoreDO` to a past timestamp within 30 days, add a temporary, admin-authenticated or secret-guarded method inside `StoreDO` that computes `await this.ctx.storage.getBookmarkForTime(targetTimestamp)`, calls `await this.ctx.storage.onNextSessionRestoreBookmark(bookmark)` (saving the returned undo bookmark to logs first), and calls `this.ctx.abort()`, then remove that temporary endpoint in the next deploy.

---

## 11. Post-Deploy Verification Checklist & Troubleshooting

Wait **~5 minutes** after `cf deploy` for Durable Object rollover, then verify:

- [ ] **Health check:**
  ```bash
  curl -i https://<YOUR_PUBLIC_HOST>/api/health
  ```
  Expect HTTP `200` with `{"status":"ok","db":"ok","time":"..."}`.
- [ ] **Edge-cached public endpoints:**
  ```bash
  curl -i https://<YOUR_PUBLIC_HOST>/api/store/config
  curl -i https://<YOUR_PUBLIC_HOST>/api/store/cities
  ```
  Expect HTTP `200` with `Cache-Control: public, max-age=60`.
- [ ] **Storefront SSR & static assets:** Open `/`, `/shop`, and `/search` on desktop and mobile; verify pages render and `/_next/static/*` assets load with HTTP `200`.
- [ ] **Admin login & password rotation:** Sign in at `/admin/login` using `ADMIN_EMAIL` and `ADMIN_PASSWORD`, then change your password in Admin → Profile (and verify `/admin/users`).
- [ ] **Media upload & processing:** Upload a product image in Admin → Products; confirm client-side WebP conversion, background `image.process` completion, and `200 OK` on `/uploads/...`.
- [ ] **Checkout & atomic stock decrement:** Place a guest Cash on Delivery test order; confirm stock decrements immediately, the order appears in Admin → Orders, and cancelling restores stock.
- [ ] **Background jobs & DO Alarms:** Confirm queued jobs (`image.process`, `notify.send`, and `orders.expire_unpaid` for online orders) complete cleanly in `jobs` / observability logs.

### Troubleshooting

| Symptom / Error | Likely Cause & Fix |
| --- | --- |
| **`401 Unauthorized` or expired session in `cf` CLI** | Your CLI OAuth token expired. Run `./node_modules/.bin/cf auth whoami` to inspect, then `./node_modules/.bin/cf auth login` (or `./node_modules/.bin/cf auth login -f`). |
| **Temporary missing JS/CSS chunk (`404`) or hydration mismatch right after `cf deploy`** | Normal during the ~5-minute `deferred` DO rollover window when static `ASSETS` updated before the active `StoreDO` hibernated/restarted. Wait ~5 minutes and hard-refresh. |
| **Admin login or forms rejected (`403` / CSRF / invalid origin)** | `APP_URL` and `BETTER_AUTH_URL` in `cloudflare.config.ts` do not exactly match the browser's `https://...` origin, or `BETTER_AUTH_SECRET` is missing. Fix `cloudflare.config.ts`, verify secrets (`cf workers secrets list --worker zainwear`), and redeploy. |
| **Google Sign-In fails (`redirect_uri_mismatch`)** | Ensure `<APP_URL>/api/auth/callback/google` is added to Google Cloud Console Authorized redirect URIs and both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set as secrets. |
| **Saved payment or WhatsApp keys fail to decrypt** | `APP_ENCRYPTION_KEY` is missing, malformed (must be 32 bytes base64 from `openssl rand -base64 32`), or was changed after saving encrypted settings. Restore the original key. |
| **DO SQLite errors (`too many SQL variables` or `LIKE` pattern error) in custom code** | DO SQLite caps bound parameters at **100** and `LIKE` patterns at **50 UTF-8 bytes**. Wrap dynamic `IN` lists with `chunk(ids, 50)` and search terms with `likePattern()` from `server/db/client.ts`. |
| **Emails not sending** | Verify `RESEND_API_KEY` is set (`cf workers secrets list --worker zainwear`), `MAIL_FROM` uses a domain verified in Resend, and DNS records in Cloudflare are **DNS only**. |

### Streaming Live Logs (`Observability`)

`observability: { enabled: true }` is enabled in `cloudflare.config.ts`. Stream live Worker and `StoreDO` console logs with:

```bash
./node_modules/.bin/cf observability tail --worker zainwear
```

Filter to errors only:

```bash
./node_modules/.bin/cf observability tail --worker zainwear \
  --filters '{"filterCombination":"and","filters":[{"key":"$metadata.level","type":"string","operation":"eq","value":"error"}]}'
```

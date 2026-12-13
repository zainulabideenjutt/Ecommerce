# Build Phases

The doc's 4 build phases are kept as **Stages 1–4**. Each stage is split into small phases that can be built, tested and approved one at a time. The `Ph` column in `docs/PLAN.md` refers to the stage.

**Rules for every phase**

- Build only what the phase lists. Nothing from a later phase, nothing from "Not in v1".
- A phase is done only when its **test gate** passes:
  1. `npm run typecheck`, `npm run lint` and `npm test` (Vitest) are green.
  2. The phase's own automated tests (listed below) exist and pass.
  3. **agent-browser check:** once, after the tests pass, Claude walks the phase's "You check" steps in a real browser at **375px, 768px and 1280px**, light and dark: no horizontal scroll, touch targets ≥ 44px, no console/page errors, checked by text (rules in `docs/TESTING.md`). Screenshots are saved for review. (Phase 0 just loads `/` and `/api/health`.)
  4. Earlier phases' tests still pass (no regressions).
- At the end of each phase: report which FR/NFR IDs are done, give the screenshot folder and any bugs found (and fixed), wait for approval, then commit.
- At the end of each **stage**: full Playwright suite + an agent-browser exploratory QA pass (dogfood) over the whole site, with a bug report.

**Phase report format**

```
Phase N — <name>
Done:        FR-… / NFR-… IDs
Tests:       Vitest x passed · Playwright y passed · typecheck/lint OK
Browser:     pages checked at 375 / 768 / 1280 → screenshots: test-results/agent-browser/phase-NN/
Bugs found:  … (fixed, test added)
Not done:    … (and why)
Your check:  the "You check" steps below
```

---

## Stage 1 — Catalog, cart, checkout with COD, basic admin

### Phase 0 — Project foundation
- **Build:** vinext app with pinned versions; Tailwind v4; shadcn/ui (replaced `@ui-sdk/react` in Phase 3); Hono mounted at `/api` with `GET /api/health`; Hono RPC client; Drizzle + SQLite (WAL, foreign keys, busy timeout) with `DATA_DIR`; migration + seed scripts; `lib/` (money in paisa, +92 phone normalize/validate, error shape, AES-GCM secret encryption, slug, rate limiter); `Queue` interface + SQLite `jobs` driver + worker; `Storage` interface + local-disk driver (`UPLOADS_DIR`); i18n helper; Vitest + Playwright config; `.env.example`; `.npmrc` with `save-exact`.
- **Covers:** NFR-13, NFR-14 (paths outside the deploy folder), NFR-15 (structure)
- **Tests:** unit tests for money formatting, phone validation, encryption round-trip, queue enqueue → run → retry → fail; API test for `/api/health`; Playwright smoke opens `/`.
- **You check:** `npm run dev` starts; `/api/health` returns OK.

### Phase 1 — Design system and site shell
- **Build:** design direction via the frontend-design skill (colour, type, spacing tokens); `components/ui` (shadcn/ui since Phase 3: button, input, select, dialog, sheet, badge, sonner toast); storefront layout (announcement bar "Free delivery all over Pakistan", header with logo/search/cart count/account, hamburger menu on mobile, footer with contact, WhatsApp, social links, policy links); `settings` table + `GET /api/store/config`; seed store settings, delivery toggle **off**, Pakistani cities.
- **Covers:** FR-1.3, FR-1.4, FR-S.0, FR-S.3 (off state), NFR-1
- **Tests:** API test for store config; Playwright: header/footer render, hamburger opens on 375px, no horizontal scroll at 3 widths.
- **You check:** look and feel of the shell at 375 / 768 / 1280.

### Phase 2 — Admin login, roles and admin shell
- **Build:** Better Auth (email + password) for admin/staff; `admin` plugin roles; role middleware (Admin vs Staff); `activity_log`; `/admin/login`; admin layout that works on a phone; `/admin/users` (create Admin/Staff); `/admin/activity`; seed first admin from env.
- **Covers:** FR-A8.1, FR-A8.2, NFR-6, NFR-7 (login rate limit, CSRF)
- **Tests:** staff blocked from admin-only routes (403); login rate limit; activity log written on user create.
- **You check:** log in as admin and as staff on your phone; staff can't see users or settings.

### Phase 3 — Catalog management (admin)
- **Build:** categories (one sub-level, image), brands, attributes + values (size, colour), tags; products with variants (own SKU, price, stock), rich-text description (sanitized), specifications, sale price with start/end dates, weight, GST %, COD-disabled flag, status (draft/published/hidden), featured, SEO fields; image upload → WebP sizes via job, drag to reorder; duplicate; soft delete; stock adjust with `stock_movements`; low-stock threshold + `/admin/inventory`.
- **Covers:** FR-A2.1, FR-A2.2, FR-A2.3, FR-A2.4, FR-A2.6, NFR-4 (image pipeline)
- **Tests:** product service (create/update/duplicate, unique slug/SKU, one-level categories, reserved slugs); image job makes WebP files; stock adjust logs a movement.
- **You check:** create a few real products with variants and photos from your phone.

### Phase 4 — Storefront catalog
- **Build:** home page (banner slider, category tiles, featured, new arrivals, on sale) + admin banners and home sections; category listing `/[category]` with filters (price, category, size, colour, brand, in stock), sort (newest, price ↑↓, best selling), load more (12–24); product page `/[category]/[product]` with gallery + pinch zoom, variants, price / sale % off, stock status, quantity capped at stock with "Only X left", delivery + open-parcel line, size chart link, share buttons, related products; sticky add-to-cart bar on mobile; bottom-sheet filters (mobile), collapsible sidebar (tablet), fixed sidebar + mega menu (desktop).
- **Covers:** FR-1.1, FR-1.2, FR-A5.2, FR-2.1–2.5, FR-4.1–4.5, FR-4.7 (reviews part of FR-4.6 comes in Phase 17)
- **Tests:** listing service (each filter, each sort, pagination, effective sale price within date window); seed 10,000 products and assert listing < 500 ms (NFR-5); Playwright: filter and sort on 375 and 1280, variant switch updates price/stock, qty + disables at stock.
- **You check:** browse on your phone like a customer.

### Phase 5 — Search
- **Build:** FTS5 table + rebuild on product save; `/search` page; autocomplete after 2 characters; friendly no-results page with popular products.
- **Covers:** FR-3.1, FR-3.2, FR-3.3, NFR-5
- **Tests:** search by name, SKU, category, tag; suggest ignores < 2 chars; 10k-product search < 500 ms.
- **You check:** search from the header on mobile.

### Phase 6 — Cart (guest)
- **Build:** guest cart in a TanStack DB local collection (localStorage); `POST /api/cart/quote` (server pricing: subtotal, delivery "Free", total, capped quantities, "Only X left", stock-dropped warnings); `/cart` page; mini cart count in header.
- **Covers:** FR-5.1 (guest), FR-5.2, FR-5.4, FR-S.3, NFR-15
- **Tests:** pricing service (sale windows, GST-inclusive totals, D10); quote caps qty at stock and lowers it when stock drops; client totals ignored.
- **You check:** add, change, remove items; try to exceed stock.

### Phase 7 — Checkout with Cash on Delivery and guest orders
- **Build:** `/checkout` (name, +92 phone, city dropdown, address, optional email, notes, COD, open-parcel notice, policy links); `POST /api/checkout/orders` (re-price, atomic stock reserve, COD rules: max order value, city, product, blacklisted phone → no COD (D2); idempotency key; rate limit); order number + guest token; "We have received your order" page; "My recent orders" from localStorage; track by number + phone; order detail page; cancel before shipping (stock restored); invoice PDF with GST breakdown.
- **Covers:** FR-6 (steps 1–5), FR-6.1, FR-6.2, FR-6.3, FR-5.5, FR-8.2 (no tracking yet), FR-8.3, FR-8.4, FR-C.1 (status), FR-R.1 (shown), FR-T.1, FR-T.2, NFR-12, D2, D10
- **Tests:** order service (stock reserved atomically; two buyers racing for the last item, only one wins; COD limits; blacklist blocks COD; idempotent retry makes one order; cancel restores stock); **Playwright guest COD checkout end-to-end at 375px and 1280px**.
- **You check:** place real test orders on your phone, cancel one, track one from another browser.

### Phase 8 — Order management (admin)
- **Build:** `/admin/orders` (filters: status, date, payment method, city; search by number/name/phone); pending-confirmation queue with call / WhatsApp buttons; confirm (call/WhatsApp + note); status changes through the state machine with history (time + who); edit items/address before shipping (re-price, stock delta); cancel with stock restore; customer's past orders and return count on the order page; phone blacklist page; print invoice.
- **Covers:** FR-A3.1, FR-A3.2 (notifications hooked in Phase 11), FR-A3.4, FR-C.1, FR-C.2, FR-C.3, FR-A4.2 (blacklist part)
- **Tests:** state machine (every allowed and blocked transition); history + activity log written; edit adjusts stock correctly; staff can do all of this.
- **You check:** process orders end-to-end on your phone as staff.

### Phase 9 — Dashboard, content and store settings
- **Build:** dashboard (today/month sales, order counts, pending, low stock, 30-day chart, latest 10 orders; staff sees no sales); static pages + FAQs (admin editor and storefront `/pages/[slug]`, `/faqs`); contact page with form + WhatsApp + phone, messages inbox; store settings (name, logo, contacts, WhatsApp, socials, currency format); delivery settings page (charge toggle, COD max value, open-parcel text; zones come in Phase 13); 404 page.
- **Covers:** FR-A1.1, FR-A1.2, FR-11.1, FR-A6.1, FR-A6.2, FR-A6.3 (partial)
- **Tests:** dashboard numbers match seeded orders; contact form rate limit; sanitized page HTML.
- **You check:** edit policy pages and settings; see them change on the site.

**Stage 1 gate:** full Playwright run (browse → cart → COD checkout → admin confirm → cancel) at 375 and 1280. A Stage 1 store can take real COD orders.

---

## Stage 2 — Accounts, OTP, notifications, coupons, shipping zones

### Phase 10 — Customer accounts
- **Build:** sign up / log in with email or phone + password (Google optional); phone OTP over WhatsApp via `WhatsAppProvider` console driver (D7); forgot password via email or OTP; profile, change password, saved addresses (pick at checkout); DB cart + merge guest cart on login; `/account/orders`; wishlist + move to cart; admin customers list (orders count, total spent, history) and block customer.
- **Covers:** FR-7.1–7.4, FR-5.1 (customer), FR-8.1, FR-9.1, FR-A4.1, FR-A4.2, NFR-7 (OTP rate limit)
- **Tests:** OTP flow with the console driver; guest cart merge; blocked customer can't log in or order; address ownership checks.
- **You check:** register with your own number, check the OTP in the dev console log.

### Phase 11 — Notifications
- **Build:** email (Nodemailer) and WhatsApp senders via the queue; templates per event and channel with admin editor; sends on order received, confirmed, shipped, delivered, refund processed.
- **Covers:** FR-10.1, FR-10.2, FR-A6.5, FR-A3.2 (notification part), D7
- **Added 2026-12-12:** the WhatsApp Cloud API driver and its settings page (connect, message templates, test message, recent problems).
- **Tests:** each status change enqueues exactly one notification per channel; template variables render; failed sends retry; the WhatsApp driver against a fake Meta API.
- **You check:** place and confirm an order; read the messages in the dev log / test inbox.

### Phase 12 — Coupons
- **Build:** admin coupons (fixed / %, min order, max uses total and per customer, expiry, specific products/categories); apply one coupon in cart and checkout with clear errors; redemptions recorded.
- **Covers:** FR-5.3, FR-A5.1
- **Tests:** every coupon rule incl. per-customer limit by user **or** phone; expired / invalid messages; usage counted only for placed orders.
- **You check:** create coupons and try them as a customer.

### Phase 13 — Delivery zones and charges
- **Build:** zones with fees, cities mapped to zones, per-city COD on/off; "Charge delivery fee" toggle on → fee on product page, cart and checkout; "Free delivery above" with "Add Rs. X more" based on subtotal **before** coupon (D6).
- **Covers:** FR-S.0–S.3, FR-A6.3, FR-4.5, FR-5.2, D6
- **Tests:** delivery service (toggle off/on, each zone, threshold edge cases, coupon doesn't affect threshold).
- **You check:** flip the toggle and watch the site's messaging change.

**Stage 2 gate:** full regression + Playwright logged-in checkout with coupon and delivery fee.

---

## Stage 3 — Online payments, courier, returns

### Phase 14 — JazzCash and Easypaisa
- **Build:** `PaymentGateway` interface; JazzCash (wallet + card via JazzCash) and Easypaisa classes against sandbox; server-side callback verification; payment status per order; retry or switch to COD; unpaid orders auto-cancelled after 60 min (D1); payment settings (keys encrypted, enable/disable).
- **Covers:** FR-P.1–P.4, FR-A6.4, NFR-8, D1, D8
- **Tests:** forged/invalid callbacks rejected; paid only after verification; duplicate callbacks are safe; expiry job restores stock.
- **You check:** pay with sandbox accounts on your phone.

### Phase 15 — Leopards Courier
- **Build:** `CourierProvider` interface + Leopards class; courier settings (credentials encrypted, origin address, default weight, test button); book shipment (single + bulk) only for confirmed/packed orders, open-parcel text in instructions; tracking number + link saved and shown; airway bill print; status sync job (shipped, delivered, returned).
- **Covers:** FR-S.4, FR-S.5, FR-A3.3, FR-A6.6, FR-R.1, FR-8.2 (tracking)
- **Tests:** Leopards client against recorded sandbox responses; sync maps statuses through the state machine; can't book unconfirmed orders.
- **You check:** book a sandbox shipment and print the airway bill.

### Phase 16 — Returns, refunds and exchanges
- **Build:** "received back" → Returned + stock restored; refunds (amount, method, reference) → Refunded + notify; COD becomes paid on delivery (D3); customer return/exchange request within admin-set window (reason, photo); admin approve/reject; replacement order at Rs. 0 for exchanges (D5).
- **Covers:** FR-R.2–R.5, FR-A3.5, D3, D5
- **Tests:** no refund before parcel received; stock restored once only; window enforced; replacement order reserves stock and links back.
- **You check:** run a refused-COD, an online refund and an exchange end-to-end.

### Phase 16b — Staff permissions
- **Build:** `staff_permissions` table (existing staff backfilled with the defaults); permission catalog in `shared/permissions.ts`; `requirePermission(...)` on every admin route, page guards, sidebar, command search and dashboard sales by permission; Team list (Access column), Add/Edit team member "Access & permissions" card with defaults, select-all per section and Reset to defaults (Stitch screens "Admin Team", "Admin Add Team Member", "Admin Edit Team Member"); activity log `user.permissions_change`.
- **Covers:** FR-A8.1, FR-A8.2, FR-A8.3
- **Tests:** defaults on create; grant/revoke applies on the next request and is logged; each order action needs its own permission; settings/reports/team/activity stay 403 for staff whatever is granted; menu follows permissions.
- **You check:** add a staff member, untick a section, sign in as them on your phone and confirm it's gone.

### Phase 16c — My profile for team accounts
- **Build:** `/admin/profile` (admin: name, email with current password + notice to the old email, password; staff: password only, read-only name/email and their access); own row on Team links to My profile; store account shows a "signed in as Admin/Staff" banner with a link to the admin panel and no profile editing for team accounts; `/api/me` profile/password and Better Auth self-service endpoints blocked for team accounts.
- **Covers:** FR-A8.2, FR-A8.4
- **Tests:** email change needs the current password, is unique, logged, notifies the old address and signs out other devices; staff can't change name/email; team accounts blocked on `/api/me` and `/api/auth/update-user|change-email|change-password`; customers unaffected.
- **You check:** as admin change your email and password on your phone; as staff confirm only the password can change.

**Stage 3 gate:** full regression + Playwright online-payment checkout (sandbox) and return flow.

---

## Stage 4 — Reports, reviews, SEO, analytics, launch

### Phase 17 — Reviews
- **Build:** review form for customers with a delivered order (stars, text, optional photo); admin approve / hide / delete; approved reviews + rating summary on product page; rating shown on cards.
- **Covers:** FR-4.6, FR-9.2, FR-A5.3
- **Tests:** only delivered buyers can review, once per product; pending reviews hidden; rating averages update.

### Phase 18 — Reports and CSV
- **Build:** reports (sales by day/month, top products, by city, by payment method) with CSV/Excel export; product CSV import (queued, with error report) and export.
- **Covers:** FR-A7.1, FR-A2.5
- **Tests:** report totals match seeded orders; import validates rows and is idempotent by SKU.

### Phase 18b — Size guides
- **Build:** `size_guides` table + `size_guide_id` on categories and products (one migration); `/admin/size-guides` list, `/new` and `/[id]` pages with a table builder (sizes × measurements in cm, drag to reorder, sizes pre-filled from the Size attribute), "How to measure" text + picture, fit note; guide picker on category and product edit pages; storefront "Size guide" opens a Sheet (bottom on mobile, right on desktop) with cm / inches switch and the selected size highlighted, on the product page and quick view; activity log `size_guide.*`; permission `catalog.attributes`.
- **Covers:** FR-4.3, FR-A2.7
- **Tests:** guide CRUD validates rows/columns and logs; product guide beats category beats parent category; no guide → no link; deleting a guide clears assignments; staff without `catalog.attributes` get 403; panel opens on the product page without navigating and switches units.
- **You check:** make a guide, attach it to a category, open a product on your phone and switch cm / inches.

### Phase 18c — Finding things and previews
- **Build:** search, filters, sort and pagination on admin Tags, Low stock and Brands (redesigned from Stitch); live page preview, search result preview and share preview in the admin page editor (search preview also on category edit); settings sections share one header and tab bar so only the content changes, with Coupons as a tab (the sidebar Coupons page stays); search, status tabs, period / payment filters and sort on the customer's My orders.
- **Covers:** FR-8.1, FR-A2.4, FR-A2.6, FR-A5.1, FR-11.1, NFR-10
- **Tests:** customers only find their own orders; status counts follow the other filters; brand counts skip deleted products; switching settings tabs keeps the header and tabs mounted.
- **You check:** search your orders on your phone, filter Low stock to sold out, edit a page and watch the previews change.

### Phase 19 — SEO and analytics
- **Build:** meta title/description everywhere, Open Graph tags, sitemap.xml, robots.txt, canonical URLs; GA4 + Meta Pixel with view, add-to-cart, checkout and purchase events.
- **Covers:** NFR-10, NFR-11
- **Tests:** sitemap lists published products only; OG tags present; purchase event fires once per order.

### Phase 20 — Launch hardening
- **Build/verify:** Lighthouse mobile ≥ 80 and < 3 s on 4G; image and bundle tuning; security pass (headers, rate limits, XSS/CSRF/SQLi checks, secrets); daily backups of SQLite + uploads to off-server storage; cross-browser run (Android Chrome, iPhone Safari, desktop Chrome/Edge/Firefox); production build for the chosen host; legal pages ready for lawyer review.
- **Covers:** NFR-2, NFR-3, NFR-4, NFR-6–9, NFR-12, NFR-14
- **Tests:** full regression at 375 / 768 / 1280; backup restore drill.

**Stage 4 gate:** go-live checklist signed off by you.

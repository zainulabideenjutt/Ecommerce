# Build Plan — Schema, API, Pages

Status: **APPROVED (2026-12-01)**. Source: `E-commerce Website — Functional Requirements (Pakistan).md`.

Conventions: `id` = integer PK autoincrement unless noted. Money = integer paisa. Time = integer unix ms. `created_at`/`updated_at` on every table unless noted. Enums are `text` columns with a Zod enum in `shared/`. `Ph` column = the stage (the doc's build phase 1–4) in which the item is first built; the detailed phases are in `docs/PHASES.md`.

---

## 1. Database schema (Drizzle, SQLite WAL)

### 1.1 Auth and users (Better Auth)

Better Auth owns `user`, `session`, `account`, `verification`. Plugins: `phoneNumber` (OTP, FR-7.2/7.3), `admin` (roles + ban, FR-A4.2/A8.1), optional `google` social provider (FR-7.1).

| Table | Columns | Indexes / notes | FR | Ph |
| --- | --- | --- | --- | --- |
| `user` | id (text), name, email (nullable, unique), email_verified, phone_number (unique, nullable), phone_number_verified, image, **role** (`customer`\|`staff`\|`admin`), **banned**, ban_reason, ban_expires | unique(email), unique(phone_number), idx(role) | 7.1, 7.2, A4.2, A8.1 | 1 (admin/staff), 2 (customers) |
| `session` | id, user_id → user, token, expires_at, ip_address, user_agent, impersonated_by | idx(user_id), unique(token) | 7.1 | 1 |
| `account` | id, user_id → user, provider_id, account_id, password (argon2/bcrypt hash), access/refresh tokens | idx(user_id) | 7.1, NFR-6 | 1 |
| `verification` | id, identifier, value, expires_at | idx(identifier) — OTP + password reset | 7.2, 7.3 | 2 |
| `addresses` | user_id → user, full_name, phone, city_id → cities, address_line, is_default | idx(user_id) | 7.4, 6 | 2 |

### 1.2 Catalog

Every product has **at least one variant**; a "simple" product has one default variant. Stock and SKU always live on the variant so cart, orders and stock logic have one path.

| Table | Columns | Indexes / notes | FR | Ph |
| --- | --- | --- | --- | --- |
| `categories` | parent_id → categories (nullable), name, slug, image_path, sort_order, is_active, meta_title, meta_description | unique(slug), idx(parent_id, sort_order). API enforces max one level of nesting and rejects reserved slugs (`cart`, `checkout`, `search`, `account`, `admin`, `orders`, `pages`, `api`, …) | 2.1, A2.6 | 1 |
| `brands` | name, slug, logo_path | unique(slug) | 2.3, A2.6 | 1 |
| `attributes` | name (e.g. Size, Color), slug, kind (`size`\|`color`\|`other`), sort_order | unique(slug) | 4.3, A2.6 | 1 |
| `attribute_values` | attribute_id → attributes, value, slug, color_hex (nullable), sort_order | unique(attribute_id, slug) | 2.3, 4.3 | 1 |
| `products` | name, slug, description_html (sanitized), specifications (json `[{label,value}]`), category_id → categories, brand_id → brands (nullable), price, sale_price (nullable), sale_starts_at, sale_ends_at, weight_grams, status (`draft`\|`published`\|`hidden`), is_featured, gst_percent (nullable), cod_disabled, size_chart_page_id → pages (nullable), meta_title, meta_description, **denormalized:** min_price, total_stock, sold_count, rating_avg, rating_count, deleted_at | unique(slug), idx(status, created_at), idx(category_id, status), idx(brand_id), idx(min_price), idx(sold_count), idx(is_featured). Soft delete (orders reference it) | 2.2–2.4, 4.2, A2.1, A2.3, T.1, C (COD per product) | 1 |
| `product_variants` | product_id → products, sku, price (nullable = use product price), sale_price (nullable), stock, weight_grams (nullable), is_default, is_active, sort_order | unique(sku), idx(product_id) | 4.3, 4.4, A2.2 | 1 |
| `variant_option_values` | variant_id → product_variants, attribute_value_id → attribute_values | PK(variant_id, attribute_value_id), idx(attribute_value_id) — powers size/color filters | 2.3, 4.3 | 1 |
| `product_images` | product_id → products, storage_key, width, height, alt, sort_order | idx(product_id, sort_order). Sizes (320/640/1024 WebP) derived from key | 4.1, A2.1, NFR-4 | 1 |
| `tags` | name, slug | unique(slug) | 3.1, A2.1 | 1 |
| `product_tags` | product_id, tag_id | PK(product_id, tag_id), idx(tag_id) | 3.1 | 1 |
| `products_fts` | FTS5 virtual table: name, sku (all variant SKUs), category, brand, tags; `rowid = products.id` | Hand-written migration; rebuilt per product by the product service on save | 3.1, 3.2, NFR-5 | 1 |
| `stock_movements` | variant_id → product_variants, delta, reason (`order_reserved`\|`order_cancelled`\|`order_edited`\|`return_restocked`\|`admin_adjust`\|`csv_import`), order_id (nullable), actor_user_id (nullable) | idx(variant_id, created_at), idx(order_id) — audit trail for every stock change | 5.5, A3.4, A3.5, R.2, R.5 | 1 |

### 1.3 Cart and wishlist

Guest carts live in localStorage (TanStack DB local collection) and are priced by `POST /api/cart/quote`. Customer carts live in the DB.

| Table | Columns | Indexes / notes | FR | Ph |
| --- | --- | --- | --- | --- |
| `carts` | user_id → user (unique), coupon_code (nullable) | unique(user_id) | 5.1, 5.3 | 2 |
| `cart_items` | cart_id → carts, variant_id → product_variants, qty | unique(cart_id, variant_id) | 5.1 | 2 |
| `wishlist_items` | user_id → user, product_id → products | PK(user_id, product_id) | 9.1 | 2 |

### 1.4 Delivery and geography

| Table | Columns | Indexes / notes | FR | Ph |
| --- | --- | --- | --- | --- |
| `delivery_zones` | name (e.g. Same city, Major cities, Rest of Pakistan), fee, sort_order | — | S.1 | 2 |
| `cities` | name, province, zone_id → delivery_zones (nullable), cod_enabled, is_active, sort_order | unique(name, province), idx(is_active). Seeded with Pakistani cities | 6, S.1, COD per city | 1 (seed list) |

The return window (`returns.window_days`, default 7, 0–90 days after delivery; FR-R.4) is edited on the delivery settings page. Delivery toggles (`delivery.charge_enabled` default **false**, `delivery.free_above_enabled`, `delivery.free_above_amount`, `delivery.default_zone_id`) live in `settings`.

### 1.5 Coupons

| Table | Columns | Indexes / notes | FR | Ph |
| --- | --- | --- | --- | --- |
| `coupons` | code (uppercase), type (`fixed`\|`percent`), value (paisa or basis points), min_order_amount, max_uses_total, max_uses_per_customer, used_count, expires_at, is_active, applies_to (`all`\|`products`\|`categories`) | unique(code) | 5.3, A5.1 | 2 |
| `coupon_products` | coupon_id, product_id | PK both | A5.1 | 2 |
| `coupon_categories` | coupon_id, category_id | PK both | A5.1 | 2 |
| `coupon_redemptions` | coupon_id, order_id, user_id (nullable), phone, amount | idx(coupon_id, user_id), idx(coupon_id, phone) — per-customer limit counts by user **or** phone | A5.1 | 2 |

### 1.6 Orders, payments, shipping, returns

**Order status** (FR-8.1): `pending_confirmation` → `confirmed` → `packed` → `shipped` → `delivered`; plus `cancelled`, `returned`, `refunded`.

Allowed transitions (enforced in `orders.transition()`):

| From | To |
| --- | --- |
| pending_confirmation | confirmed, cancelled |
| confirmed | packed, shipped (via Leopards booking), cancelled |
| packed | shipped (via Leopards booking), cancelled |
| shipped | delivered, returned (only after "received back") |
| delivered | returned (approved return received back) |
| returned | refunded (only if the order was paid) |

Cancel restores stock. Customer/guest cancel only before `shipped` (FR-8.3). Leopards booking only from `confirmed`/`packed` (FR-C.1).

| Table | Columns | Indexes / notes | FR | Ph |
| --- | --- | --- | --- | --- |
| `orders` | order_number (e.g. `10234`), user_id (nullable), guest_token_hash (sha256, nullable), status, payment_method (`cod`\|`jazzcash`\|`easypaisa`, D8), payment_status (`unpaid`\|`paid`\|`failed`\|`refunded`), customer_name, phone, email, city_id, city_name, province (snapshots), address_line, notes, subtotal, discount_total, delivery_fee, tax_total, grand_total, coupon_id, coupon_code, confirmed_via (`call`\|`whatsapp`), confirmed_at, cancelled_at, cancel_reason, shipped_at, delivered_at, returned_at, refunded_at, ip_address, user_agent, idempotency_key, replacement_for_order_id → orders (nullable, D5) | unique(order_number), unique(idempotency_key), idx(status, created_at), idx(phone), idx(user_id, created_at), idx(city_id), idx(payment_method), idx(created_at) | 6, 6.3, 8.*, P.1, C.1, C.3, T.1, A3.1 | 1 |
| `order_items` | order_id → orders, product_id, variant_id, product_name, variant_label, sku, image_key (snapshots), unit_price (price actually charged), list_price, qty, line_total, gst_percent, line_tax | idx(order_id), idx(product_id) (top products / review eligibility) | 6, 8.2, A3.4, A7.1, 9.2 | 1 |
| `order_status_history` | order_id, from_status, to_status, note, contact_method, actor_type (`customer`\|`guest`\|`staff`\|`admin`\|`system`\|`courier`), actor_user_id, actor_name | idx(order_id, created_at) | A3.2 | 1 |
| `payments` | order_id, gateway, amount, status (`initiated`\|`paid`\|`failed`\|`refunded`), gateway_ref, raw_payload (json), verified_at | idx(order_id), unique(gateway, gateway_ref) | P.1–P.4 | 3 |
| `refunds` | order_id, amount, method (`jazzcash`\|`easypaisa`\|`bank_transfer`\|`cash`), reference_number, note, created_by, created_by_name | idx(order_id) | R.3, A3.5 | 3 |
| `shipments` | order_id, courier (`leopards`), tracking_number, tracking_url, status (`booked`\|`in_transit`\|`delivered`\|`returning`\|`returned`\|`cancelled`), raw_status, weight_grams, cod_amount, special_instructions (includes open-parcel text), airway_bill_url, booked_by, booked_at, last_synced_at, received_back_at, received_back_by | idx(order_id), unique(courier, tracking_number), idx(status, last_synced_at) | S.4, S.5, R.1, R.2, A3.3, A3.5 | 3 |
| `return_requests` | order_id, user_id (nullable), type (`return`\|`exchange`), reason (`wrong_size`\|`damaged`\|`not_as_described`\|`changed_mind`\|`other`), details, photo_storage_key (private, under `private/returns/`, served only to staff), status (`requested`\|`approved`\|`rejected`\|`received`\|`completed`), admin_note, decided_by, decided_by_name, decided_at, replacement_order_id → orders (nullable, D5) | idx(order_id), idx(status, created_at) | R.4, R.5 | 3 |
| `return_request_items` | return_request_id, order_item_id, qty | PK both | R.4 | 3 |

### 1.7 Fraud control

| Table | Columns | Indexes / notes | FR | Ph |
| --- | --- | --- | --- | --- |
| `phone_blacklist` | phone (PK), reason, created_by | — | C.2, A4.2 | 1 |

Past order / return counts (FR-C.3) are queried live from `orders` by phone — no extra table.

### 1.8 Reviews

| Table | Columns | Indexes / notes | FR | Ph |
| --- | --- | --- | --- | --- |
| `reviews` | product_id, user_id, order_id, rating (1–5), body, photo_storage_key, status (`pending`\|`approved`\|`hidden`) | unique(user_id, product_id), idx(product_id, status, created_at) | 4.6, 9.2, A5.3 | 4 |

### 1.9 Content and marketing

| Table | Columns | Indexes / notes | FR | Ph |
| --- | --- | --- | --- | --- |
| `banners` | image_key, mobile_image_key, title, link_url, sort_order, is_active | idx(is_active, sort_order) | 1.1, A5.2 | 1 |
| `home_sections` | key (`category_tiles`\|`featured`\|`new_arrivals`\|`on_sale`), title, is_active, sort_order, item_limit | unique(key) | 1.2, A5.2 | 1 |
| `pages` | slug, title, body_html, meta_title, meta_description, is_system (About, Shipping, Returns, Privacy, Terms can't be deleted) | unique(slug) | 11.1, A6.1, R.1, NFR-12 | 1 |
| `faqs` | question, answer, sort_order, is_active | — | 11.1, A6.1 | 1 |
| `contact_messages` | name, phone, email, message, is_read | idx(is_read, created_at) | 11.1 | 1 |

### 1.10 Settings, notifications, jobs, audit

| Table | Columns | Indexes / notes | FR | Ph |
| --- | --- | --- | --- | --- |
| `settings` | key (PK, e.g. `store.name`, `delivery.charge_enabled`, `cod.max_order_value`, `payments.jazzcash.merchant_id`), value (json), is_secret (value AES-GCM encrypted), updated_by | — | A6.2–A6.6, S.0–S.3, T.1 | 1 |
| `notification_templates` | event (`order_received`\|`order_confirmed`\|`order_shipped`\|`order_delivered`\|`refund_processed`\|`otp`), channel (`email`\|`whatsapp`, D7), subject, body (with `{{order_number}}` etc.), is_active | unique(event, channel) | 10.1, 10.2, A6.5 | 2 |
| `jobs` | type, payload (json), status (`pending`\|`running`\|`done`\|`failed`), attempts, max_attempts, run_at, locked_at, locked_by, last_error, completed_at | idx(status, run_at) | Queue interface | 1 |
| `staff_permissions` | user_id → user (cascade), permission (key from `shared/permissions.ts`) | pk(user_id, permission), idx(user_id) | A8.3 | 16b |
| `activity_log` | user_id, user_name, action, entity_type, entity_id, meta (json), ip_address | idx(created_at), idx(entity_type, entity_id), idx(user_id) | A8.2, A3.2 | 1 |
| `rate_limits` | key (PK), count, reset_at | — (Better Auth uses its own storage option pointed at the same DB) | NFR-7 | 1 |

### 1.11 Relations summary

`categories` 1–n self (one level) · `categories` 1–n `products` · `brands` 1–n `products` · `products` 1–n `product_variants`, `product_images`, `reviews` · `product_variants` n–n `attribute_values` · `products` n–n `tags` · `user` 1–n `addresses`, `orders`, `wishlist_items`, `reviews`; 1–1 `carts` · `orders` 1–n `order_items`, `order_status_history`, `payments`, `refunds`, `shipments`, `return_requests` · `cities` n–1 `delivery_zones` · `coupons` n–n `products`/`categories`, 1–n `coupon_redemptions`.

---

## 2. Hono API (`/api`)

Auth: **P** public, **G** guest token or owner, **C** logged-in customer, **S** staff or admin, **A** admin only.

### 2.1 Store config and content

| Method & path | Auth | Purpose | FR | Ph |
| --- | --- | --- | --- | --- |
| GET `/store/config` | P | Store name, logo, contacts, WhatsApp, socials, delivery rule text, open-parcel text, enabled payment methods, COD limit | 1.3, 1.4, 4.5, S.3, R.1 | 1 |
| GET `/home` | P | Banners + active home sections with products/category tiles | 1.1, 1.2 | 1 |
| GET `/pages/:slug` | P | Static page | 11.1 | 1 |
| GET `/faqs` | P | FAQ list | 11.1 | 1 |
| POST `/contact` | P (rate-limited) | Contact form | 11.1 | 1 |
| GET `/cities` | P | Active cities grouped by province | 6 | 1 |

### 2.2 Catalog and search

| Method & path | Auth | Purpose | FR | Ph |
| --- | --- | --- | --- | --- |
| GET `/categories` | P | Tree (one level) | 2.1 | 1 |
| GET `/categories/:slug` | P | Category + children + SEO meta | 2.1, NFR-10 | 1 |
| GET `/brands` | P | Brand list | 2.3 | 1 |
| GET `/products` | P | Listing: `category, brand, size, color, min, max, inStock, sort=newest\|price_asc\|price_desc\|best_selling, page, limit(12–24)` | 2.2–2.5, NFR-5 | 1 |
| GET `/products/facets` | P | Available filter values + counts for the current query | 2.3 | 1 |
| GET `/products/:slug` | P | Detail: images, variants with stock/price, effective sale price, % off, specs, delivery line | 4.1–4.5, T.1 | 1 |
| GET `/products/:slug/related` | P | Same-category products | 4.6 | 1 |
| GET `/search` | P | FTS on name, SKU, category, tags; returns popular products when empty | 3.1, 3.3 | 1 |
| GET `/search/suggest?q=` | P | Autocomplete (≥ 2 chars, top 8) | 3.2 | 1 |

### 2.3 Cart

| Method & path | Auth | Purpose | FR | Ph |
| --- | --- | --- | --- | --- |
| POST `/cart/quote` | P | Price a guest cart `{items, couponCode?, cityId?}` → lines with capped qty + "Only X left" + stock warnings, subtotal, discount, delivery fee/"Free", "Add Rs. X more", total | 5.1–5.4, S.3 | 1 |
| GET `/cart` | C | Customer cart lines (priced by `/cart/quote`) | 5.1, 5.2 | 2 |
| PUT `/cart/items/:variantId` | C | Set qty (capped at stock) | 5.1, 5.4 | 2 |
| DELETE `/cart/items/:variantId` | C | Remove line | 5.1 | 2 |
| POST `/cart/merge` | C | Merge local guest cart after login | 5.1 | 2 |
| PUT `/cart/coupon` · DELETE `/cart/coupon` | C | Apply / remove one coupon (clear error if invalid/expired) | 5.3 | 2 |

### 2.4 Checkout and payments

| Method & path | Auth | Purpose | FR | Ph |
| --- | --- | --- | --- | --- |
| POST `/checkout/orders` | P/C (rate-limited, idempotency key) | Create order: validate address/phone/city, re-price, re-check + reserve stock in one transaction, coupon, delivery, COD rules (max value, city, product, blacklist), status `pending_confirmation`. Returns order number, guest access token, and gateway redirect for online methods | 5.5, 6, 6.1–6.3, C.1, P.1 | 1 (COD), 3 (online) |
| POST `/checkout/orders/:number/pay` | G | Retry online payment or switch to COD | P.3 | 3 |
| POST `/payments/:gateway/callback` | P (signature-verified) | Gateway webhook → verify server-side → mark paid/failed | P.2, P.4 | 3 |
| GET `/payments/:gateway/return` | P | Browser return URL → verify → redirect to result page | P.2, P.3 | 3 |

### 2.5 Orders (customer and guest)

Guest access: `X-Order-Token` header (token from localStorage) or token obtained via lookup.

| Method & path | Auth | Purpose | FR | Ph |
| --- | --- | --- | --- | --- |
| POST `/orders/recent` | P | Body: `[{number, token}]` from localStorage → summaries | 6.3, 8.4 | 1 |
| POST `/orders/lookup` | P (rate-limited) | Order number + phone → access token | 8.4 | 1 |
| GET `/orders/:number` | G/C | Detail: items, totals, address, payment method, status history, tracking number + link | 8.2, S.5 | 1 |
| POST `/orders/:number/cancel` | G/C | Cancel before shipped; restores stock | 8.3 | 1 |
| GET `/orders/:number/invoice.pdf` | G/C | Invoice PDF | T.2 | 1 |
| GET `/me/orders` | C | My Orders list with status | 8.1 | 2 |
| POST `/orders/:number/returns` | C/G (rate-limited) | Return/exchange request within window: multipart `data` (JSON: type, items, reason, details) + optional `photo` (JPG/PNG/WebP, 5 MB, stored privately as WebP) | R.4 | 3 |

### 2.6 Account (Better Auth + extras)

| Method & path | Auth | Purpose | FR | Ph |
| --- | --- | --- | --- | --- |
| `/auth/*` | — | Better Auth: sign-up/in (email or phone + password), phone OTP send/verify, forgot/reset password via email or OTP, sign-out, optional Google | 7.1–7.3, NFR-6, NFR-7 | 1 (admin login), 2 |
| GET · PATCH `/me` | C | Profile | 7.4 | 2 |
| GET · POST · PATCH · DELETE `/me/addresses[/:id]` | C | Saved addresses | 7.4 | 2 |
| GET · POST · DELETE `/me/wishlist[/:productId]` | C | Wishlist | 9.1 | 2 |
| POST `/me/wishlist/:productId/move-to-cart` | C | Move to cart | 9.1 | 2 |
| GET `/me/reviews` | C | Delivered products not yet reviewed, and own reviews with status | 9.2 | 4 |
| POST `/products/:id/reviews` | C | Create review (only with delivered order), status pending | 9.2 | 4 |
| GET `/products/:slug/reviews` | P | Approved reviews + rating summary | 4.6 | 4 |
| GET `/reviews/:id/photo` | P | Review photo; before approval only for its author and staff | 9.2 | 4 |

### 2.7 Admin (`/api/admin`)

| Method & path | Auth | Purpose | FR | Ph |
| --- | --- | --- | --- | --- |
| GET `/dashboard` | S (sales cards A only) | Today/month sales, order counts, pending, low-stock, 30-day chart, latest 10 orders | A1.1, A1.2 | 1 |
| GET · POST `/products` · GET · PATCH · DELETE `/products/:id` | A | Product CRUD (soft delete) incl. variants, SEO, sale window, status, featured | A2.1–A2.3 | 1 |
| POST `/products/:id/duplicate` | A | Duplicate | A2.1 | 1 |
| POST `/products/:id/images` · PATCH `/products/:id/images/order` · DELETE `/product-images/:id` | A | Upload (→ WebP job), reorder, delete | A2.1, NFR-4 | 1 |
| PATCH `/variants/:id/stock` | A | Adjust stock (logs movement) | A2.2 | 1 |
| GET `/inventory/low-stock` | S | Below threshold | A2.4 | 1 |
| POST `/products/import` · GET `/products/export.csv` | A | CSV import (queued) / export | A2.5 | 4 |
| CRUD `/categories`, `/brands`, `/attributes`, `/attributes/:id/values`, `/tags` | A | Taxonomy | A2.6 | 1 |
| GET `/orders` | S | Filters: status, date, payment method, city; search by number/name/phone; `?queue=pending` | A3.1 | 1 |
| GET `/orders/:id` | S | Detail + status history + customer's past orders/returns count + blacklist flag | A3.1, C.3 | 1 |
| POST `/orders/:id/confirm` | S | Confirm with `via: call\|whatsapp` + note | C.1, A3.2 | 1 |
| POST `/orders/:id/status` | S | Other allowed transitions (packed, delivered manually, …) | A3.2 | 1 |
| PATCH `/orders/:id` | S | Edit items/address before shipping (re-price, stock delta) | A3.4 | 1 |
| POST `/orders/:id/cancel` | S | Cancel + restore stock | A3.4, C.1 | 1 |
| GET `/orders/:id/invoice.pdf` | S | Print invoice | A3.3, T.2 | 1 |
| POST `/orders/:id/shipment` · POST `/shipments/bulk` | S | Book Leopards (single/bulk), tracking auto-filled | S.4, A3.3 | 3 |
| GET `/orders/:id/airway-bill` | S | Airway bill PDF/link from Leopards | A3.3 | 3 |
| POST `/orders/:id/received-back` | S | Mark parcel received → Returned, restore stock | R.2, A3.5 | 3 |
| POST `/orders/:id/refunds` | S | Amount, method, reference → Refunded, notify. A cancelled order that was paid keeps the status Cancelled and only its payment becomes Refunded | R.3, A3.5 | 3 |
| GET `/returns` · GET `/returns/:id` · GET `/returns/:id/photo` · POST `/returns/:id/approve` · POST `/returns/:id/reject` | S | Return requests (tabs, search), detail, private photo, decision with note | R.4, R.5 | 3 |
| POST `/returns/:id/replacement-order` | S | For an approved exchange: create a Rs. 0 replacement order with chosen items (decision D5) | R.4, R.5 | 3 |
| GET `/customers` · GET `/customers/:id` | A | List with orders count + total spent; history | A4.1 | 2 |
| POST · DELETE `/customers/:id/block` | A | Block / unblock | A4.2 | 2 |
| GET · POST · DELETE `/blacklist[/:phone]` | S (A to remove) | Phone blacklist | C.2, A4.2 | 1 |
| CRUD `/coupons` | A | Coupons | A5.1 | 2 |
| CRUD `/banners` + PATCH `/banners/order` · GET · PATCH `/home-sections` | A | Home content | A5.2 | 1 |
| GET `/reviews` · PATCH `/reviews/:id` · DELETE `/reviews/:id` | A | Approve / hide / delete | A5.3 | 4 |
| CRUD `/pages`, `/faqs` · GET · PATCH `/contact-messages` | A | Content | A6.1 | 1 |
| GET · PATCH `/settings/store` | A | Store settings | A6.2 | 1 |
| GET · PATCH `/settings/delivery` · CRUD `/delivery-zones` · PATCH `/cities/:id` | A | Delivery toggle, zones, free-above, COD limits, open-parcel text, city zone/COD | A6.3, S.0–S.2 | 1 (toggle/COD), 2 (zones) |
| GET · PATCH `/settings/payments` | A | Gateway keys (write-only, encrypted), enable/disable | A6.4 | 1 (COD), 3 |
| GET · PATCH `/notification-templates` | A | Email/WhatsApp templates | A6.5 | 2 |
| GET · PATCH `/whatsapp` · PUT `/whatsapp/connection` · POST `/whatsapp/templates` (`/refresh`) · POST `/whatsapp/test` · GET `/whatsapp/test/:id` | A | WhatsApp Cloud API connection (token write-only), on/off, message templates and their approval, test message | 10.1, D7 | 2 |
| GET · PATCH `/settings/courier` · POST `/settings/courier/test` | A | Leopards credentials, origin, default weight | A6.6 | 3 |
| GET `/reports/:report` (`sales`, `top-products`, `by-city`, `by-payment-method`) `?from&to&groupBy&format=json\|csv\|xlsx` | A | Reports + export | A7.1 | 4 |
| GET · POST · PATCH `/users[/:id]` | A | Admin/Staff users | A8.1 | 1 |
| GET `/activity-log` | A | Activity log | A8.2 | 1 |

### 2.8 Internal

| Method & path | Auth | Purpose | Ph |
| --- | --- | --- | --- |
| POST `/internal/jobs/run` | shared secret | Cron trigger for job worker (alternative to `npm run worker`) | 1 |
| Job types | — | `image.process`, `notify.send`, `courier.sync` (Leopards status → shipped/delivered/returned), `products.import`, `orders.expire_unpaid` (decision D1) | 1–3 |

`/sitemap.xml` and `/robots.txt` are vinext route handlers reading from the server services (NFR-10, Phase 4).

---

## 3. Pages

### 3.1 Storefront

| Route | Page | FR | Ph |
| --- | --- | --- | --- |
| `/` | Home: slider, category tiles, featured, new arrivals, on sale | 1.1–1.4 | 1 |
| `/[category]` | Category listing (parent shows sub-category chips): grid, filters (bottom sheet on mobile), sort, load more | 2.1–2.5 | 1 |
| `/[category]/[product]` | Product detail: gallery + zoom, variants, qty cap, delivery + open-parcel line, add/buy/wishlist, share, reviews, related; sticky add-to-cart on mobile | 4.1–4.7, NFR-10 URL | 1 |
| `/search?q=` | Results with filters; friendly no-results + popular | 3.1–3.3 | 1 |
| `/cart` | Cart with stock caps/warnings, coupon, totals | 5.1–5.4 | 1 |
| `/checkout` | Address (or saved), city, payment method, notes, policy links, summary, place order | 6, R.1, NFR-12 | 1 |
| `/checkout/pay/[number]` | Gateway result: success / failed → retry or switch to COD | P.3 | 3 |
| `/order-received/[number]` | "We have received your order" (not "confirmed") | 6 step 5 | 1 |
| `/orders/recent` | My recent orders (guest, from localStorage) | 6.3, 8.4 | 1 |
| `/orders/track` | Track by order number + phone | 8.4 | 1 |
| `/orders/[number]` | Order detail: status timeline, tracking, cancel, invoice, return request | 8.2, 8.3, R.4, T.2 | 1 |
| `/orders/[number]/return` | Return or exchange request: items and quantity, reason, note, photo, days left in the window | R.4 | 3 |
| `/account/login` · `/account/register` · `/account/forgot-password` · `/account/verify-phone` | Auth | 7.1–7.3 | 2 |
| `/account` | Profile + change password | 7.4 | 2 |
| `/account/orders` | My Orders | 8.1 | 2 |
| `/account/addresses` | Saved addresses | 7.4 | 2 |
| `/account/wishlist` | Wishlist | 9.1 | 2 |
| `/account/reviews`, `/account/reviews/[productId]` | Products to review and own reviews; write a review | 9.2 | 4 |
| `/contact` | Form + WhatsApp + phone | 11.1 | 1 |
| `/faqs` | FAQs | 11.1 | 1 |
| `/pages/[slug]` | About, Shipping Policy, Return & Exchange, Privacy, Terms, size charts | 11.1, NFR-12 | 1 |
| `not-found` | 404 with search + popular products | — | 1 |

### 3.2 Admin (`/admin`, works on phone)

Staff see only what their permissions allow (FR-A8.3, `shared/permissions.ts`). Default: Dashboard (order cards, no sales), Orders, Returns, Blacklist (add), Low stock. Settings, Reports, Team and Activity log are always admin only.

| Route | Page | Role | FR | Ph |
| --- | --- | --- | --- | --- |
| `/admin/login` | Login | — | A8.1 | 1 |
| `/admin` | Dashboard | S/A | A1.1, A1.2 | 1 |
| `/admin/orders` | Orders table + filters + bulk book | S | A3.1, A3.3 | 1 |
| `/admin/orders/pending` | Pending confirmation queue (call / WhatsApp buttons, confirm/cancel) | S | C.1, A3.1, A3.2 | 1 |
| `/admin/orders/[id]` | Order detail: items, edit, status actions, history, customer stats, shipment, refund, invoice | S | A3.2–A3.5, C.3 | 1 |
| `/admin/returns` | Return requests (tabs: requested, approved, rejected, completed, all; search) | S | R.4, R.5 | 3 |
| `/admin/returns/[id]` | Request detail: items, reason, photo, approve/reject, next steps | S | R.4, R.5 | 3 |
| `/admin/returns/[id]/replacement` | Create the Rs. 0 replacement order for an approved exchange | S | R.4, D5 | 3 |
| `/admin/orders/[id]/refund` | Refund form (amount, method, reference, note) | S | R.3, A3.5 | 3 |
| `/admin/products` · `/new` · `/[id]` | Product list / editor (variants, images drag-reorder, SEO) | A | A2.1–A2.3 | 1 |
| `/admin/products/import` | CSV import/export | A | A2.5 | 4 |
| `/admin/inventory` | Low stock | S | A2.4 | 1 |
| `/admin/categories` · `/brands` · `/attributes` | Taxonomy | A | A2.6 | 1 |
| `/admin/customers` · `/[id]` | Customers | A | A4.1, A4.2 | 2 |
| `/admin/blacklist` | Phone blacklist | S/A | C.2 | 1 |
| `/admin/coupons` · `/[id]` | Coupons | A | A5.1 | 2 |
| `/admin/banners` · `/admin/home-sections` | Home content | A | A5.2 | 1 |
| `/admin/reviews` | Review moderation | A | A5.3 | 4 |
| `/admin/pages` · `/[id]` · `/admin/faqs` · `/admin/messages` | Content | A | A6.1, 11.1 | 1 |
| `/admin/settings/store` · `/delivery` · `/payments` · `/notifications` · `/courier` | Settings | A | A6.2–A6.6 | 1–3 |
| `/admin/reports` | Reports + export | A | A7.1 | 4 |
| `/admin/users` · `/admin/activity` | Users, activity log | A | A8.1, A8.2 | 1 |

---

## 4. Decisions and open questions

### Decided (2026-12-01)

- **D1 Unpaid online orders:** created as `pending_confirmation` + `unpaid` with stock reserved; if still unpaid after 60 min (customer neither paid nor switched to COD), the `orders.expire_unpaid` job cancels the order and restores stock.
- **D2 Blacklisted phones:** blocked from **COD only**; prepaid methods (JazzCash, Easypaisa) still allowed. Checkout hides COD and explains why.
- **D3 Post-delivery returns on COD orders:** a COD order's `payment_status` becomes `paid` when it is marked Delivered. An approved, received-back return then uses the same refund form as online orders (Returned → Refunded).
- **D4 URLs:** category at `/[category-slug]`, product at `/[category-slug]/[product-slug]`, static pages at `/pages/[slug]`. Category slugs may not use reserved route names.

- **D5 Exchanges:** once an exchange request is approved, staff create a replacement order from the return request page (`/admin/returns/[id]/replacement`). It copies the customer and address, staff pick the replacement items, and it is priced at Rs. 0 (no delivery fee, no COD amount). It links back to the original order and still reserves stock and goes through the normal confirm → ship flow.

- **D6 Free-delivery threshold:** compared against the **original subtotal, before** the coupon discount.
- **D7 WhatsApp instead of SMS:** OTP (FR-7.2, FR-7.3) and order notifications (FR-10.1/10.2) go out over **WhatsApp** (plus email where an address is given). There is no SMS channel. A `WhatsAppProvider` interface has two drivers: the WhatsApp Cloud API driver (`server/notify/whatsapp-cloud.ts`), used once an Admin has connected the account and switched it on, and a console driver that only logs. WhatsApp delivers only approved templates, so each message has one: named `zw_<event>_<hash of its text>` for order events and `zw_login_code` for codes. New wording is sent for approval automatically and the approved version stays in use until then. Better Auth's phone-number plugin `sendOTP` hook calls the WhatsApp provider.
- **D8 Payment methods:** Cash on Delivery + **JazzCash** + **Easypaisa** only. No card gateway (Safepay, PayFast, bank). Bank transfer (a "nice to have" in the doc) is also left out; it can be added later as one more `PaymentGateway` class.
- **D9 UI library:** shadcn/ui (Radix, `radix-nova` style), set up with the official `shadcn` CLI; `radix-ui` 1.8.1 and `shadcn` 4.23.1 pinned; all styling in Tailwind CSS. Replaced UI SDK on 2026-12-02 at the owner's request (Phase 3).
- **D10 GST:** prices GST-inclusive by default; setting `tax.prices_include_tax` (default `true`) allows exclusive pricing; invoices show a per-product GST breakdown.

No open questions remain.

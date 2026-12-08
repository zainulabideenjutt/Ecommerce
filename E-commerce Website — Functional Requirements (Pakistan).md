# E-commerce Website — Functional Requirements (Pakistan)

Dec 1, 2026 · @Asad Raza

## Overview

A single-vendor online store for the Pakistan market, fully responsive on mobile, tablet and laptop, with Cash on Delivery plus local digital payments at launch. This document lists the v1 (MVP) feature set only: what a normal Pakistani store needs, nothing extra.

**Target market:** Pakistan. Currency PKR (Rs.), English UI (Urdu optional later), phone numbers in +92 format, cities/provinces of Pakistan.

**User roles**

| Role | What they can do |
| --- | --- |
| Guest | Browse, search, add to cart, checkout as guest (phone + address) |
| Customer | Everything a guest can, plus account, order history, wishlist, saved addresses, reviews |
| Admin | Manage products, orders, customers, discounts, content, settings, reports |
| Staff (optional) | Limited admin: processes orders by default; the admin can grant or revoke other sections per person (FR-A8.3); never settings or reports |

## Customer features

Eleven customer modules cover the full journey from landing to repeat purchase. Each FR below is a testable requirement.

### 1. Home page

- FR-1.1 Show a banner slider (admin-managed images with links).
- FR-1.2 Show category tiles, featured products, new arrivals and on-sale products.
- FR-1.3 Header with logo, search bar, cart icon with item count, account link; mobile uses a hamburger menu.
- FR-1.4 Footer with contact info, WhatsApp link, social links, and policy pages.

### 2. Categories and product listing

- FR-2.1 Categories support one level of sub-categories (e.g. Men > Shirts).
- FR-2.2 Listing page shows product image, name, price, sale price and "Out of stock" badge.
- FR-2.3 Filters: price range, category, size, color, brand, in-stock only.
- FR-2.4 Sort by: newest, price low–high, price high–low, best selling.
- FR-2.5 Pagination or "Load more" (12–24 products per page).

### 3. Search

- FR-3.1 Keyword search on product name, SKU, category and tags.
- FR-3.2 Search suggestions (autocomplete) after 2 characters.
- FR-3.3 Friendly "no results" page with popular products.

### 4. Product detail page

- FR-4.1 Image gallery with zoom (pinch-zoom on mobile).
- FR-4.2 Name, price, sale price with % off, SKU, stock status, description, specifications.
- FR-4.3 Variants (size, color) with separate stock and price per variant; a "Size guide" link that opens the product's size guide (FR-A2.7) in a panel on the same page (bottom sheet on mobile, side panel on desktop) without leaving the product: size table with a cm / inches switch, the selected size highlighted, "How to measure" text and picture, and a fit note. The link is hidden when no guide applies.
- FR-4.4 Quantity selector capped at the available stock of the selected variant: the + button disables at the maximum and shows "Only X left". Buttons: "Add to cart", "Buy now", "Add to wishlist".
- FR-4.5 Delivery info line: "Free delivery" while delivery charges are off; the delivery fee and free-delivery threshold when they are on (FR-S.3). Also shows "Open parcel before you pay" (FR-R.1).
- FR-4.6 Customer reviews and star ratings; related products.
- FR-4.7 Share buttons (WhatsApp, Facebook, copy link).

### 5. Cart

- FR-5.1 Add, update quantity, remove items; cart persists for guests (local storage) and customers (database).
- FR-5.2 Show subtotal, discount, delivery fee ("Free" while delivery charges are off) and grand total in PKR.
- FR-5.3 Apply one coupon code; show clear error if invalid or expired.
- FR-5.4 The customer can never raise a quantity above available stock: the + button and the quantity input are capped at stock, with an "Only X left" message. If stock drops after the item was added, the cart shows a warning and lowers the quantity.
- FR-5.5 Stock is re-checked on the server when the order is placed; if it is no longer enough, the order is blocked with a clear message.

### 6. Checkout

1. Customer enters (or picks a saved) address: name, phone (+92 3XX XXXXXXX validation), city (dropdown of Pakistani cities), full address, optional email.
2. System applies delivery: free while delivery charges are off; when on, by city/zone and order value (FR-S.1, FR-S.2).
3. Customer picks payment method (see Payments section).
4. Customer reviews order summary and places order.
5. System creates the order with status "Pending confirmation" and a unique order number, reserves the stock, and shows a "We have received your order" page — not "confirmed". The order is confirmed only after staff contact the customer (FR-C.1).

- FR-6.1 Guest checkout allowed without creating an account.
- FR-6.2 Optional order notes field.
- FR-6.3 For guest orders, save the order number and a secure order-access token in the browser's local storage, so the guest can see status and cancel from the same device without logging in (a "My recent orders" link in the header/footer).

### 7. Accounts

- FR-7.1 Sign up / log in with email or phone + password; Google login optional.
- FR-7.2 Phone OTP verification via SMS (recommended to reduce fake COD orders).
- FR-7.3 Forgot password via email or OTP.
- FR-7.4 Profile, saved addresses (multiple), change password.

### 8. Orders and tracking

- FR-8.1 "My Orders" list with status: Pending confirmation, Confirmed, Packed, Shipped, Delivered, Cancelled, Returned, Refunded. Customers can search by order number or product name, filter by status, period and payment method, and sort by date.
- FR-8.2 Order detail shows items, totals, address, payment method and Leopards tracking number with link.
- FR-8.3 Customers and guests can cancel an order before it is shipped.
- FR-8.4 Guest order tracking: automatic on the same device from local storage (FR-6.3); from any other device by order number + phone.

### 9. Wishlist and reviews

- FR-9.1 Logged-in customers can save products to a wishlist and move them to cart.
- FR-9.2 Only customers with a delivered order for that product can leave a review (1–5 stars, text, optional photo); reviews need admin approval.

### 10. Notifications to customer

- FR-10.1 Email and/or SMS on: order received ("We've received your order; our team will call or WhatsApp you to confirm it"), confirmed, shipped (with Leopards tracking), delivered, and refund processed.
- FR-10.2 WhatsApp messages for the same events (optional, via WhatsApp Business API).

### 11. Static pages

- FR-11.1 About Us, Contact Us (form + WhatsApp + phone), FAQs, Shipping Policy, Return & Exchange Policy, Privacy Policy, Terms & Conditions — all editable from admin.

## Payments, shipping and Pakistan-specific needs

Cash on Delivery is mandatory at launch because most Pakistani shoppers still prefer it; add at least one digital option alongside it.

### Payment methods

| Method | Priority | Notes |
| --- | --- | --- |
| Cash on Delivery (COD) | Must have | Admin can set a max COD order value and disable COD per city or product |
| JazzCash (wallet + card) | Must have | Via JazzCash merchant API |
| Easypaisa | Must have | Via Easypaisa merchant API |
| Debit/credit card | Should have | Via a local gateway (e.g. PayFast, Safepay, or bank gateway) |
| Bank transfer | Nice to have | Customer uploads payment screenshot; admin verifies manually |

- FR-P.1 Online payment status is stored per order: Unpaid, Paid, Failed, Refunded.
- FR-P.2 Payment gateway callbacks/webhooks must be verified server-side before marking an order Paid.
- FR-P.3 Failed online payments let the customer retry or switch to COD.
- FR-P.4 Payment gateway integrations must be pluggable (one interface, one class per gateway).

### Shipping and delivery

- FR-S.0 Delivery is free by default. Admin has a "Charge delivery fee" toggle, off at launch.
- FR-S.1 When the toggle is on, admin sets delivery rates by city or zone (e.g. same city, major cities, rest of Pakistan).
- FR-S.2 When the toggle is on, admin can optionally turn on "Free delivery above" and set the amount (e.g. Rs. 3,000).
- FR-S.3 The website tells customers the current delivery rule. Off: "Free delivery all over Pakistan" in the announcement bar and product page. On: the fee on product page, cart and checkout, plus "Add Rs. X more for free delivery" when FR-S.2 is on.
- FR-S.4 Courier: Leopards Courier via its API, managed from the admin panel — book shipment, get tracking number automatically, print airway bill, and sync status (shipped, delivered, returned) back to the order. Courier code sits behind an interface so others can be added later.
- FR-S.5 Tracking number and Leopards tracking link shown to the customer and sent by SMS/email.

### COD fraud control

- FR-C.1 Every new order starts as "Pending confirmation". Admin or staff contact the customer (call or WhatsApp), then mark it Confirmed, or Cancelled if the customer can't be reached or the order is fake. Only confirmed orders can be booked with Leopards.
- FR-C.2 Admin can blacklist phone numbers with repeated refused deliveries.
- FR-C.3 Admin sees each customer's past order and return count on the order page.

### Returns and exchanges

- FR-R.1 Open-parcel policy: the customer may open and check the parcel before paying. Shown on product page, checkout and the policy page, and added to the Leopards booking instructions.
- FR-R.2 COD, customer not satisfied: customer refuses and pays nothing; the parcel comes back via Leopards; when it is received, the order becomes Returned and stock is restored.
- FR-R.3 Online payment (JazzCash, Easypaisa, card), customer not satisfied: customer hands the parcel back to the rider; after the parcel is received back, admin or staff initiate the refund from the order page; order becomes Refunded and the customer is notified. No refund before the parcel is received.
- FR-R.4 After delivery, customer can request return/exchange within an admin-set window (e.g. 7 days) from "My Orders", with reason and optional photo.
- FR-R.5 Admin approves or rejects; stock is restored on approved returns.

### Tax and invoices

- FR-T.1 Prices entered as tax-inclusive by default; optional GST % setting per product.
- FR-T.2 Printable/downloadable invoice per order (PDF).

## Admin panel

The admin panel runs the whole store without touching code; it must also work on a phone, since owners often process orders on mobile.

### 1. Dashboard

- FR-A1.1 Cards for today's / this month's sales (PKR), number of orders, pending orders, low-stock products.
- FR-A1.2 Sales chart for the last 30 days and a list of the latest 10 orders.

### 2. Products and inventory

- FR-A2.1 Create, edit, delete, duplicate products: name, slug, description (rich text), images (multiple, drag to reorder), price, sale price with optional start/end date, SKU, stock, weight, category, tags, brand.
- FR-A2.2 Variants (size/color) each with own SKU, price and stock.
- FR-A2.3 Publish / draft / hidden status; mark as featured.
- FR-A2.4 Low-stock alert at an admin-set threshold. The list can be searched (product, variant, SKU), filtered (sold out / running low, category, product status) and sorted.
- FR-A2.5 Bulk import/export products via CSV.
- FR-A2.6 Manage categories (with image), brands, and attributes. Brand and tag lists can be searched, filtered by use and sorted, and show how many products use each.
- FR-A2.7 Size guides: create, edit and delete size guides (name, size rows, measurement columns in cm with inches worked out automatically, "How to measure" text and picture, fit note). Assign a guide to a category (used by its products and sub-categories) and optionally override it on a single product. The product page uses the product's guide, else its category's, else the nearest parent category's.

### 3. Orders

- FR-A3.1 Order list with filters (status, date, payment method, city) and search by order number, name or phone; a separate "Pending confirmation" queue.
- FR-A3.2 "Confirm order" button used after contacting the customer, with a note on how they were reached (call/WhatsApp). Every status change is logged with time and admin/staff name, and triggers the customer notification.
- FR-A3.3 Book Leopards shipment from the order page (single or bulk), tracking number filled automatically, print invoice and airway bill.
- FR-A3.4 Edit order (items, address) before shipping; cancel with stock restore.
- FR-A3.5 Returned parcels: mark "received back", restore stock, and for online payments initiate the refund (amount, method, reference number). Admin and staff can both do this.

### 4. Customers

- FR-A4.1 Customer list with orders count and total spent; view order history.
- FR-A4.2 Block customer / blacklist phone number.

### 5. Marketing

- FR-A5.1 Coupons: fixed amount or %, min order value, max uses (total and per customer), expiry date, specific products/categories.
- FR-A5.2 Manage home page banners and featured sections.
- FR-A5.3 Approve, hide or delete product reviews.

### 6. Content and settings

- FR-A6.1 Edit static pages and FAQs. The page editor previews the page, its search result and its shared link while typing.
- FR-A6.2 Store settings: name, logo, contact info, WhatsApp number, social links, currency format.
- FR-A6.3 Delivery settings: "Charge delivery fee" toggle (off by default), zone rates, "Free delivery above" toggle and amount, COD limits, open-parcel policy text.
- FR-A6.4 Payment gateway keys (stored encrypted), enable/disable each method.
- FR-A6.5 Email/SMS templates for order notifications.
- FR-A6.6 Leopards Courier settings: API key/password (stored encrypted), pickup/origin address, default package weight.

### 7. Reports

- FR-A7.1 Sales by day/month, top products, sales by city, sales by payment method; export to CSV/Excel.

### 8. Admin users

- FR-A8.1 Multiple admin users with roles (Admin, Staff); Staff cannot see settings or reports.
- FR-A8.2 Activity log of important admin actions.
- FR-A8.3 Per-staff permissions: a new Staff account gets the default permissions (process orders, returns and refunds, add to blacklist, view low stock, dashboard without sales); the admin can see each staff member's permissions and grant or revoke any of them (catalog, customers, marketing, content, sales figures, stock changes, blacklist removal). Settings, reports, the team and the activity log stay admin only. Changes apply immediately and are logged.
- FR-A8.4 Every team member has a My profile page in the admin panel. Admins change their own name, email (current password required; the old email is notified; other devices are signed out) and password. Staff change only their password; their name and email are managed by an admin on the Team page. Team accounts can't change their details from the store's customer account; the customer account shows that they are signed in as Admin/Staff with a link to the admin panel.

## Non-functional requirements

Mobile comes first: most Pakistani shoppers will arrive on a phone over 3G/4G, so speed and small-screen usability matter most.

### Responsive design

| Device | Width | Layout |
| --- | --- | --- |
| Mobile | < 640 px | 2-column product grid, hamburger menu, sticky "Add to cart" bar, bottom-sheet filters |
| Tablet | 640–1024 px | 3-column grid, collapsible filter sidebar |
| Laptop/desktop | > 1024 px | 4-column grid, filter sidebar always visible, mega menu |

- NFR-1 Mobile-first CSS; touch targets at least 44 × 44 px; no horizontal scrolling on any page.
- NFR-2 Tested on Chrome (Android), Safari (iPhone), and desktop Chrome/Edge/Firefox.

### Performance

- NFR-3 Pages load in under 3 seconds on a 4G connection; Lighthouse mobile performance score 80+.
- NFR-4 Images auto-resized and served as WebP, lazy-loaded; a Cloudflare CDN can be added at deployment.
- NFR-5 Product listing and search respond in under 500 ms for up to 10,000 products.

### Security

- NFR-6 HTTPS everywhere; passwords hashed (bcrypt/argon2).
- NFR-7 Protection against SQL injection, XSS and CSRF; rate limiting on login, OTP and checkout.
- NFR-8 No card data stored on our server (gateway-hosted payment pages only).
- NFR-9 Daily automated backups of the database and uploaded images (see NFR-14).

### SEO and analytics

- NFR-10 SEO-friendly URLs (/category/product-name), editable meta title/description, sitemap.xml, robots.txt, Open Graph tags for WhatsApp/Facebook sharing.
- NFR-11 Google Analytics 4 and Meta (Facebook) Pixel with purchase events.

### Legal

- NFR-12 Privacy policy, terms and return policy visible at checkout, in line with Pakistan's consumer protection rules and the Electronic Transactions Ordinance (have a local lawyer review these pages).

## Out of scope, stack and build prompt

Keep v1 lean: ship the features above, then add the items below once real orders come in.

### Not in v1

- Multi-vendor marketplace (seller accounts, commissions)
- Native Android/iOS apps (the responsive site covers mobile first)
- Loyalty points, referral program, gift cards
- Live chat bot, AI recommendations
- Multi-currency and international shipping
- Full Urdu translation (keep the code i18n-ready so it can be added later)

### Suggested tech stack

| Layer | Choice |
| --- | --- |
| Framework | [vinext](https://vinext.io/) (Next.js App Router API on Vite); storefront and admin (/admin) in one app, server-side rendering for SEO |
| UI | [shadcn/ui](https://ui.shadcn.com/) components (Radix) + Tailwind CSS |
| Client data | [TanStack DB](https://tanstack.com/db/latest) collections (cart, wishlist, admin lists) on TanStack Query; TanStack Table for admin tables; TanStack Form + Zod for forms |
| Backend / API | [Hono](https://hono.dev/) mounted inside the vinext app at /api; Zod validation; Hono RPC client for type-safe calls from the frontend |
| Auth | Better Auth (email/phone + password, sessions, Admin/Staff roles) |
| Database | SQLite in WAL mode via Drizzle ORM + drizzle-kit migrations (Drizzle also supports Cloudflare D1 for a later move) |
| Background jobs | A jobs table in SQLite, processed every minute by a worker or cron (emails, SMS, Leopards status sync), behind a queue interface so it can switch to Redis + BullMQ when hosted on a VPS |
| File storage | Local disk (/uploads) behind a storage interface; Cloudflare R2 later |
| Images | Resized and converted to WebP on upload (sharp) |
| Email | SMTP via Nodemailer; provider chosen at launch |
| Testing | Vitest for API and logic; Playwright for the checkout flow on mobile and desktop sizes |
| Hosting | Decided after development (see note below) |

**Hosting note:** Two paths fit this stack. (a) A Hostinger plan that runs Node.js apps (Business or Cloud), using vinext's Node.js output; the SQLite file and /uploads must sit outside the deploy folder so a redeploy never wipes them. (b) Cloudflare Workers, vinext's main target, with D1 in place of the SQLite file and R2 in place of local disk. vinext is labelled experimental and TanStack DB is in beta, so business logic lives in the Hono API where it does not depend on the frontend framework.

- NFR-13 Pin exact versions of vinext, shadcn/ui (radix-ui, shadcn) and TanStack DB; run the full checkout test suite before any upgrade.
- NFR-14 SQLite file and /uploads folder are backed up daily to off-server storage.
- NFR-15 Prices, stock, coupons, delivery fees and order status are calculated and enforced in the Hono API, never only in the client store.

### Build in phases

1. Catalog, cart, checkout with COD, basic admin (products + orders).
2. Customer accounts, OTP, notifications, coupons, shipping zones.
3. JazzCash/Easypaisa/card gateways, courier integration, returns.
4. Reports, reviews, SEO polish, analytics.

### Prompt to give an AI

```text
You are a senior full-stack engineer. Build a production-ready, mobile-first responsive e-commerce website for the Pakistan market (currency PKR, +92 phone numbers, Pakistani cities).

Stack: vinext (Next.js App Router API on Vite) for storefront and admin panel (/admin), shadcn/ui (Radix) + Tailwind CSS, TanStack DB + TanStack Query/Table/Form, Hono API mounted at /api with Zod validation and Hono RPC client, Better Auth, SQLite (WAL) via Drizzle ORM, background jobs in a SQLite jobs table behind a queue interface (swappable to Redis + BullMQ later), local disk file storage behind a storage interface (Cloudflare R2 later). All business rules must live in the Hono API.

Delivery is free by default (admin toggle to charge), orders start as Pending confirmation until staff confirm by phone, and customers can open the parcel before paying. Implement exactly the functional and non-functional requirements in the attached document (FR-* and NFR-* IDs). Do not add features listed under "Not in v1".

Work in phases. Start with Phase 1: database schema (migrations), models, API endpoints, storefront pages and admin resources for catalog, cart, checkout with Cash on Delivery, and order management. Before coding, list the database tables and API endpoints for my review. After each phase, list which FR IDs are done.

Keep payment gateways and couriers behind interfaces so JazzCash, Easypaisa, card gateways and couriers are separate classes (Leopards first, others later).
```

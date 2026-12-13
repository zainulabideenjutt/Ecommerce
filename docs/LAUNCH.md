# Go-live checklist

The Stage 4 gate in `docs/PHASES.md`: the store goes live when every box in sections 1–3 is ticked. Server steps are in `docs/DEPLOYMENT.md`.

## 1. Decisions only you can make

- [ ] **Hosting.** `docs/DEPLOYMENT.md` describes Cloudflare plus a free Oracle server. Approve it or choose another host.
- [ ] **WhatsApp.** Connect your WhatsApp Business account in **Admin → Settings → Notifications → WhatsApp**: enter the two IDs and the access token from Meta, create the message templates, wait for Meta to approve them, send a test, then switch it on. Until then sign-in codes and order messages are only written to the server log. Meta charges a small fee per message.
- [ ] **Delivery charges.** Delivery is free until you change it. To charge, add your zones in **Settings → Delivery & cities** (for example "Same city" and "Rest of Pakistan"), then turn on the delivery charge.
- [ ] **Courier (Phase 15).** Leopards isn't connected. Staff book parcels by hand.
- [ ] **Online payments.** Test JazzCash and Easypaisa with your own sandbox accounts, then add the live keys. Or switch them off and open with cash on delivery only.

## 2. Content

- [ ] A lawyer has reviewed the four policy pages (`docs/LEGAL-REVIEW.md`) and their text is in **Admin → Pages**
- [ ] Store name, logo, WhatsApp number, phone, email and address are correct in **Settings → Store**
- [ ] Real products with real photos, stock and size guides; test products are gone
- [ ] Delivery charge, free-delivery limit, cash on delivery limit and return days are correct
- [ ] Google Analytics and Meta Pixel IDs are added, if you use them

## 3. On the live server

- [ ] `APP_URL` was already the `https://` address when `npm run build` ran. Two security headers depend on it.
- [ ] `CLIENT_IP_HEADER=cf-connecting-ip` is set (behind Cloudflare)
- [ ] `http://` and `www.` both end up on the `https://` address
- [ ] The admin password was changed after the first sign-in
- [ ] `npm run backup -- --drill` ends with `OK`, and the backup is visible in the off-server storage
- [ ] The backup and worker lines are in `crontab -l`
- [ ] A cash on delivery order from your own phone arrives in admin, and its email arrives
- [ ] One small real payment per online method becomes **Paid**. Cancel that order, send the money back, and record it with the **Refund** button on the order
- [ ] The site comes back by itself after `sudo reboot`
- [ ] `https://pagespeed.web.dev` shows 80 or more for mobile on the home page and one product page

## 4. Checked before launch (2026-12-12, production build on the development computer)

**Speed (NFR-3, NFR-4).** Lighthouse 13.8.0, mobile, its standard slow 4G setting, through an HTTP/2 proxy similar to Cloudflare's:

| Page | Score | Main content shown |
| --- | --- | --- |
| Home | 100 | 1.6 s |
| Category | 100 | 1.4 s |
| Product | 99 | 1.5 s |
| Shop | 100 | 1.4 s |
| Bag (empty) | 95 | 2.9 s |
| Checkout (empty bag) | 88 | 3.6 s |

Checkout waits for the bag saved on the phone, so it is the one page over 3 seconds at this setting.

**Browsers (NFR-2).** A full cash on delivery purchase passed on Safari's engine (WebKit 27.2, iPhone 15 size), Chrome (Android size and desktop) and Firefox 159. Edge uses Chrome's engine and wasn't run separately. A real iPhone and a real Android phone haven't been tried.

**Security (NFR-6 to NFR-8).**

| Check | Result |
| --- | --- |
| Security headers | Content policy, no framing by other sites, no content sniffing. HTTPS-only headers switch on with an `https://` `APP_URL` |
| Too many tries | Limits on sign-in, codes, checkout, order lookup, contact, returns and reviews. Faking the address header doesn't avoid them |
| Requests from other sites | Refused (403) |
| Database and script injection | Test attacks had no effect. Queries use parameters, and admin text is cleaned when saved |
| Private files, admin API without sign-in | 404 and 401 |
| Very large requests | Refused over 1 MB, except photo and CSV uploads, which have their own limits |
| Passwords, payment keys | Hashed with argon2; encrypted in the database. No card data is stored |
| Secrets in the repository | None found |
| Known problems in packages (`npm audit`) | One, rated moderate: `fflate`, which vinext brings in for drawing share images. The store doesn't use that feature, and the only offered fix is an old vinext version. Check again at the next vinext update |

**Full test run.** 673 unit and API tests pass. The browser suite passes at 375, 768 and 1280 px; two tests were corrected and run again on their own.

**Backups (NFR-9, NFR-14).** A backup went through rclone to a second folder and was restored completely: 54 tables with the same row counts, and all 4,499 upload files identical.

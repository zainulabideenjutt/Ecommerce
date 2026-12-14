import { eq } from "drizzle-orm";
import type { DB } from "../client";
import { pages } from "../schema";
import type { SYSTEM_PAGE_SLUGS } from "@/shared/content";

// The five system pages (FR-11.1, NFR-12): drafts the admin edits in /admin/pages and a local lawyer
// reviews before launch (docs/LEGAL-REVIEW.md). They describe what the store really does: change them
// together with the feature. A missing page is inserted; a page nobody has edited gets the newer draft;
// admin edits are never overwritten.
const REVIEW_NOTE = "<!-- Draft text: have a local lawyer review this page before launch. -->";

const DEFAULTS: Array<{ slug: (typeof SYSTEM_PAGE_SLUGS)[number]; title: string; metaDescription: string; bodyHtml: string }> = [
  {
    slug: "about-us",
    title: "About us",
    metaDescription: "TotBay delivers creative toys, LED lamps, clothes, and fun essentials for kids across Pakistan with cash on delivery.",
    bodyHtml: `<p>TotBay brings creative toys, cosy clothes, and everyday essentials for kids — all in one place. We started with one simple idea: playful, trustworthy finds at a fair price, delivered right to your door anywhere in Pakistan.</p>
<h2>Why shop with us</h2>
<ul><li>Cash on delivery all over Pakistan</li><li>Open your parcel and check it before you pay</li><li>Easy 7-day return and exchange</li><li>Friendly help on WhatsApp</li></ul>
<p>Questions? Visit our contact page and we will get back to you quickly.</p>`,
  },
  {
    slug: "shipping-policy",
    title: "Shipping policy",
    metaDescription: "Delivery times, charges and cash on delivery details for orders across Pakistan.",
    bodyHtml: `${REVIEW_NOTE}
<p>We deliver all over Pakistan through trusted courier partners.</p>
<h2>Delivery time</h2>
<ul><li>Major cities (Karachi, Lahore, Islamabad, Rawalpindi): 2–4 working days</li><li>Other cities and towns: 3–6 working days</li></ul>
<p>Orders are confirmed by phone or WhatsApp before they are dispatched. Delays can happen during public holidays, bad weather or strikes.</p>
<h2>Delivery charges</h2>
<p>Any delivery charge is shown at checkout before you place your order.</p>
<h2>Cash on delivery</h2>
<p>Pay the rider in cash when your parcel arrives. You may open the parcel and check your items before paying.</p>`,
  },
  {
    slug: "return-exchange-policy",
    title: "Return & exchange policy",
    metaDescription: "Open-parcel check, size exchange, return and refund rules for TotBay orders.",
    bodyHtml: `${REVIEW_NOTE}
<h2>Open your parcel before you pay</h2>
<p>With cash on delivery you can open your parcel in front of the rider and check the items before paying. If something is wrong (wrong item, wrong size or damaged), refuse the parcel and contact us. You pay nothing.</p>
<h2>Cancel before it ships</h2>
<p>You can cancel an order from its order page at any time before it is shipped. If you already paid online, we refund the full amount.</p>
<h2>Exchange</h2>
<ul><li>Ask for a size or colour exchange within 7 days of delivery.</li><li>Items must be unused, unwashed and in the original packing with tags.</li><li>The replacement depends on stock. You don't pay for the product again.</li></ul>
<h2>Return</h2>
<ul><li>Ask for a return within 7 days of delivery. Items must be unused, unwashed and in the original packing with tags.</li><li>If we sent a wrong or faulty item, we replace it or refund you at no extra cost.</li><li>Sale items can be exchanged for size only, unless they are wrong or faulty.</li></ul>
<h2>How to ask</h2>
<p>Open your order on this website (use <a href="/orders/track">Track your order</a> if you ordered without an account), choose "Request return or exchange" and tell us the reason. A photo helps if the item is damaged. We reply on WhatsApp or by phone.</p>
<h2>Refunds</h2>
<p>We send your refund after the parcel is back with us and checked. It goes to your JazzCash or Easypaisa wallet or your bank account within 7–10 working days, and we share the transaction reference with you.</p>
<p>Nothing on this page takes away the rights you have under consumer protection law in Pakistan.</p>`,
  },
  {
    slug: "privacy-policy",
    title: "Privacy policy",
    metaDescription: "What information TotBay collects, why, who sees it and how to have it corrected or deleted.",
    bodyHtml: `${REVIEW_NOTE}
<p>We respect your privacy. This page explains what we collect, why, and who sees it.</p>
<h2>What we collect</h2>
<ul><li><strong>Orders:</strong> your name, mobile number, delivery address, email (optional), what you ordered and any note you add.</li><li><strong>Account:</strong> your saved addresses, wishlist and order history. Your password is stored scrambled, so nobody here can read it.</li><li><strong>Messages, returns and reviews:</strong> what you write to us and any photo you attach.</li><li><strong>Technical details:</strong> your internet address and browser type when you order or sign in, to stop fake orders and protect accounts.</li></ul>
<h2>Payments</h2>
<p>Online payments happen on the JazzCash or Easypaisa page. We never see or store your card number, PIN or wallet password. We only receive the result and a transaction reference.</p>
<h2>How we use it</h2>
<ul><li>To confirm, deliver and support your orders</li><li>To send order updates and sign-in codes on WhatsApp or email</li><li>To handle returns, exchanges and refunds</li><li>To prevent fraud and fake orders</li></ul>
<h2>Who we share it with</h2>
<ul><li>Courier companies, to deliver your parcel</li><li>JazzCash and Easypaisa, to take an online payment</li><li>The companies that host this website and deliver our WhatsApp messages and emails</li><li>Authorities in Pakistan, when the law requires it</li></ul>
<p>We never sell your information.</p>
<h2>Reviews</h2>
<p>When we publish your review, other customers see your first name, the first letter of your last name, your rating, your text and your photo.</p>
<h2>Cookies and your browser</h2>
<p>A cookie keeps you signed in. Your bag, recent orders and light or dark theme are remembered in your own browser. We may also use Google Analytics and the Meta (Facebook) Pixel to see which products are popular and whether our ads work; these set their own cookies.</p>
<h2>How long we keep it</h2>
<p>We keep order records for as long as we need them for returns, accounting and tax. You can delete saved addresses yourself at any time.</p>
<h2>Your choices</h2>
<p>To see, correct or delete your information, <a href="/contact">contact us</a>. We may have to keep some order records where the law requires it.</p>`,
  },
  {
    slug: "terms-and-conditions",
    title: "Terms & conditions",
    metaDescription: "The terms for using the TotBay website and placing orders in Pakistan.",
    bodyHtml: `${REVIEW_NOTE}
<p>By using this website and placing an order you agree to these terms.</p>
<h2>Your order</h2>
<ul><li>Placing an order is a request to buy. It is accepted when we confirm it by phone or WhatsApp.</li><li>We may cancel an order we cannot confirm, an item that is out of stock, or an order with an obvious price mistake. If you already paid, we refund you in full.</li><li>Please give a correct name, mobile number and address. You can cancel from your order page until the order is shipped.</li></ul>
<h2>Prices</h2>
<ul><li>All prices are in Pakistani Rupees (PKR) and include sales tax unless shown otherwise.</li><li>Any delivery charge is shown at checkout before you place the order.</li><li>One coupon can be used per order. Coupons may have an end date, a minimum order or a usage limit.</li></ul>
<h2>Payment</h2>
<ul><li><strong>Cash on delivery:</strong> pay the rider when your parcel arrives. It may not be available for some products, cities or order amounts, or after refused parcels.</li><li><strong>JazzCash and Easypaisa:</strong> pay on their secure page. An unpaid online order is cancelled automatically after 60 minutes.</li></ul>
<h2>Delivery and checking your parcel</h2>
<p>Delivery times are estimates, see our <a href="/pages/shipping-policy">Shipping policy</a>. With cash on delivery you may open the parcel and check it before paying.</p>
<h2>Products</h2>
<p>We show colours and sizes as accurately as we can. Colours may look slightly different on your screen; check the size guide before ordering.</p>
<h2>Returns, exchanges and refunds</h2>
<p>See our <a href="/pages/return-exchange-policy">Return &amp; exchange policy</a>.</p>
<h2>Your account and reviews</h2>
<ul><li>Keep your password and sign-in codes private. We never ask for them.</li><li>Only customers who received a product can review it. We check reviews first and may hide ones that are abusive, false or unrelated.</li></ul>
<h2>Law</h2>
<p>These terms follow the laws of Pakistan. Nothing here takes away the rights you have under consumer protection law.</p>
<h2>Contact</h2>
<p>For any question about these terms, please <a href="/contact">contact us</a>.</p>`,
  },
];

export function seedSystemPages(db: DB, now = Date.now()): string {
  let created = 0;
  let refreshed = 0;
  db.transaction((tx) => {
    for (const p of DEFAULTS) {
      const existing = tx.select().from(pages).where(eq(pages.slug, p.slug)).get();
      if (!existing) {
        tx.insert(pages).values({ ...p, metaTitle: null, isSystem: true, isPublished: true, createdAt: now, updatedAt: now }).run();
        created += 1;
      } else if (existing.isSystem && existing.updatedAt === existing.createdAt && existing.bodyHtml !== p.bodyHtml) {
        // updated_at stays equal to created_at, which is how an untouched draft is recognised.
        tx.update(pages).set({ bodyHtml: p.bodyHtml, metaDescription: p.metaDescription }).where(eq(pages.id, existing.id)).run();
        refreshed += 1;
      }
    }
  });
  return created || refreshed ? `${created} created, ${refreshed} untouched drafts refreshed` : "already present";
}

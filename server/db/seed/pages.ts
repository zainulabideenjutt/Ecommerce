import type { DB } from "../client";
import { pages } from "../schema";
import type { SYSTEM_PAGE_SLUGS } from "@/shared/content";

// The five system pages (FR-11.1, NFR-12): short drafts the admin edits in /admin/pages.
// A page is only inserted when its slug is missing; admin edits are never overwritten.
const REVIEW_NOTE = "<!-- Draft text: have a local lawyer review this page before launch. -->";

const DEFAULTS: Array<{ slug: (typeof SYSTEM_PAGE_SLUGS)[number]; title: string; metaDescription: string; bodyHtml: string }> = [
  {
    slug: "about-us",
    title: "About us",
    metaDescription: "Zain Wear makes comfortable tracksuits for everyday wear, delivered across Pakistan with cash on delivery.",
    bodyHtml: `<p>Zain Wear makes comfortable, good-value tracksuits for everyday wear. We started with one simple idea: clothes you can trust, at a fair price, delivered to your door anywhere in Pakistan.</p>
<h2>Why shop with us</h2>
<ul><li>Cash on delivery all over Pakistan</li><li>Open your parcel and check it before you pay</li><li>Easy size exchange</li><li>Friendly help on WhatsApp</li></ul>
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
    metaDescription: "Open-parcel check, size exchange and return rules for Zain Wear orders.",
    bodyHtml: `${REVIEW_NOTE}
<h2>Open parcel before you pay</h2>
<p>You can open your parcel in front of the rider and check the items before paying. If something is wrong (wrong item, wrong size or damaged), refuse the parcel and contact us.</p>
<h2>Exchange</h2>
<ul><li>Size or colour exchange within 7 days of delivery.</li><li>Items must be unused, unwashed and in the original packing with tags.</li><li>Contact us on WhatsApp with your order number to arrange the exchange.</li></ul>
<h2>Returns and refunds</h2>
<p>If we sent a wrong or faulty item, we will replace it or refund you at no extra cost. Refunds for prepaid orders go back to the original payment method or to your bank account within 7–10 working days.</p>
<p>Sale items can be exchanged for size only, subject to stock.</p>`,
  },
  {
    slug: "privacy-policy",
    title: "Privacy policy",
    metaDescription: "How Zain Wear collects, uses and protects your personal information.",
    bodyHtml: `${REVIEW_NOTE}
<p>We respect your privacy. This page explains what information we collect and how we use it.</p>
<h2>What we collect</h2>
<p>Your name, phone number, email (optional) and delivery address when you place an order or contact us.</p>
<h2>How we use it</h2>
<ul><li>To confirm, deliver and support your orders</li><li>To send order updates on WhatsApp or email</li><li>To prevent fraud and fake orders</li></ul>
<p>We share your delivery details only with our courier partners. We never sell your information and we never store card details.</p>
<h2>Your choices</h2>
<p>Contact us to see, correct or delete your information.</p>`,
  },
  {
    slug: "terms-and-conditions",
    title: "Terms & conditions",
    metaDescription: "The terms for using the Zain Wear website and placing orders.",
    bodyHtml: `${REVIEW_NOTE}
<p>By using this website and placing an order you agree to these terms.</p>
<h2>Orders</h2>
<ul><li>All prices are in Pakistani Rupees (PKR) and include applicable taxes unless shown otherwise.</li><li>Orders are confirmed by phone or WhatsApp. We may cancel an order we cannot confirm, or if an item is out of stock.</li><li>Product colours may look slightly different on different screens.</li></ul>
<h2>Payment</h2>
<p>We accept cash on delivery and the online payment methods shown at checkout.</p>
<h2>Returns</h2>
<p>Exchanges and returns follow our Return &amp; exchange policy.</p>
<h2>Contact</h2>
<p>For any question about these terms, please contact us.</p>`,
  },
];

export function seedSystemPages(db: DB, now = Date.now()): string {
  const result = db
    .insert(pages)
    .values(
      DEFAULTS.map((p) => ({
        ...p,
        metaTitle: null,
        isSystem: true,
        isPublished: true,
        createdAt: now,
        updatedAt: now,
      })),
    )
    .onConflictDoNothing({ target: pages.slug })
    .run();
  return result.changes ? `${result.changes} created` : "already present";
}

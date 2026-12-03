import { count } from "drizzle-orm";
import type { DB } from "../client";
import { faqs } from "../schema";

// Starter FAQs (FR-11.1). Seeded only while the FAQ list is empty, so admin edits and deletions stay.
const DEFAULTS: Array<[question: string, answer: string]> = [
  [
    "Do you offer cash on delivery?",
    "Yes. You can pay the rider in cash when your parcel arrives, anywhere in Pakistan where cash on delivery is available.",
  ],
  [
    "How long does delivery take?",
    "Usually 2–4 working days in major cities and 3–6 working days in other cities and towns. We confirm your order by phone or WhatsApp before dispatch.",
  ],
  [
    "Can I open the parcel before paying?",
    "Yes. Open your parcel in front of the rider and check your items before you pay. If anything is wrong, refuse the parcel and contact us.",
  ],
  [
    "Can I exchange the size?",
    "Yes. Size or colour exchange is free within 7 days of delivery. Items must be unused, unwashed and have their tags. Send us your order number on WhatsApp to start.",
  ],
  [
    "How can I track my order?",
    "Use the Track order page with your order number and phone number. We also send updates on WhatsApp.",
  ],
];

export function seedFaqs(db: DB, now = Date.now()): string {
  const existing = db.select({ n: count() }).from(faqs).get()?.n ?? 0;
  if (existing > 0) return "already present";
  db.insert(faqs)
    .values(DEFAULTS.map(([question, answer], sortOrder) => ({ question, answer, sortOrder, isActive: true, createdAt: now, updatedAt: now })))
    .run();
  return `${DEFAULTS.length} created`;
}

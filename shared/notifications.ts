import { z } from "zod";
import type { OrderStatus } from "./orders";

// Order notifications (FR-10.1, FR-10.2, FR-A6.5). WhatsApp always, email when the order has an address (D7).
// Pure code shared by the server (rendering what is sent) and the admin editor (live preview).

export const NOTIFICATION_EVENTS = [
  "order_received",
  "order_confirmed",
  "order_shipped",
  "order_delivered",
  "refund_processed",
] as const;
export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number];

export const NOTIFICATION_CHANNELS = ["whatsapp", "email"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

/** The order status that sends each event. Other statuses (packed, cancelled, returned) send nothing. */
export const STATUS_EVENT: Partial<Record<OrderStatus, NotificationEvent>> = {
  pending_confirmation: "order_received",
  confirmed: "order_confirmed",
  shipped: "order_shipped",
  delivered: "order_delivered",
  refunded: "refund_processed",
};

/** Variables a template may use, written as {{name}}. Tracking variables arrive with the courier (Phase 15). */
export const NOTIFICATION_VARIABLES = [
  "customer_name",
  "order_number",
  "order_total",
  "order_url",
  "store_name",
] as const;
export type NotificationVariable = (typeof NOTIFICATION_VARIABLES)[number];
export type NotificationVars = Record<NotificationVariable, string>;

export const VARIABLE_PATTERN = /\{\{\s*([a-z_]+)\s*\}\}/g;

/** Names inside {{…}} that are not known variables, for save-time validation. */
export function unknownVariables(text: string): string[] {
  const known = new Set<string>(NOTIFICATION_VARIABLES);
  const unknown = new Set<string>();
  for (const match of text.matchAll(VARIABLE_PATTERN)) {
    if (!known.has(match[1]!)) unknown.add(match[1]!);
  }
  return [...unknown];
}

/** Replaces {{variable}} with its value. Unknown names are left as written. Output is plain text. */
export function renderTemplate(text: string, vars: NotificationVars): string {
  return text.replace(VARIABLE_PATTERN, (whole, name: string) =>
    Object.hasOwn(vars, name) ? vars[name as NotificationVariable] : whole,
  );
}

/** Example values for the admin preview. */
export const SAMPLE_VARS: NotificationVars = {
  customer_name: "Ayesha Khan",
  order_number: "10234",
  order_total: "Rs. 4,499",
  order_url: "https://zainwear.pk/orders/track?number=10234",
  store_name: "Zain Wear",
};

export interface NotificationTemplateDefault {
  subject: string;
  body: string;
}

/** Starting text for every event and channel. Seeded into the table and used when a row is missing. */
export const DEFAULT_TEMPLATES: Record<NotificationEvent, Record<NotificationChannel, NotificationTemplateDefault>> = {
  order_received: {
    whatsapp: {
      subject: "",
      body: "Hi {{customer_name}}, we've received your order #{{order_number}} ({{order_total}}). Our team will call or WhatsApp you to confirm it. – {{store_name}}",
    },
    email: {
      subject: "We've received your order #{{order_number}}",
      body: "Hi {{customer_name}},\n\nThank you for shopping with {{store_name}}. We've received your order #{{order_number}} for {{order_total}}.\n\nOur team will call or WhatsApp you to confirm it before we send it.\n\nView your order: {{order_url}}\n\n{{store_name}}",
    },
  },
  order_confirmed: {
    whatsapp: {
      subject: "",
      body: "Hi {{customer_name}}, your order #{{order_number}} is confirmed. We'll let you know when it ships. – {{store_name}}",
    },
    email: {
      subject: "Your order #{{order_number}} is confirmed",
      body: "Hi {{customer_name}},\n\nYour order #{{order_number}} ({{order_total}}) is confirmed. We're packing it now and will tell you when it ships.\n\nView your order: {{order_url}}\n\n{{store_name}}",
    },
  },
  order_shipped: {
    whatsapp: {
      subject: "",
      body: "Good news {{customer_name}}! Your order #{{order_number}} is on its way. Track it here: {{order_url}} – {{store_name}}",
    },
    email: {
      subject: "Your order #{{order_number}} has shipped",
      body: "Hi {{customer_name}},\n\nYour order #{{order_number}} is on its way. You can open the parcel and check it before you pay the rider.\n\nTrack your order: {{order_url}}\n\n{{store_name}}",
    },
  },
  order_delivered: {
    whatsapp: {
      subject: "",
      body: "Hi {{customer_name}}, your order #{{order_number}} has been delivered. Thank you for shopping with {{store_name}}!",
    },
    email: {
      subject: "Your order #{{order_number}} was delivered",
      body: "Hi {{customer_name}},\n\nYour order #{{order_number}} has been delivered. We hope you love it.\n\nNeed a different size? Reply on WhatsApp within 7 days.\n\n{{store_name}}",
    },
  },
  refund_processed: {
    whatsapp: {
      subject: "",
      body: "Hi {{customer_name}}, the refund for your order #{{order_number}} has been processed. – {{store_name}}",
    },
    email: {
      subject: "Refund processed for order #{{order_number}}",
      body: "Hi {{customer_name}},\n\nThe refund for your order #{{order_number}} has been processed.\n\nView your order: {{order_url}}\n\n{{store_name}}",
    },
  },
};

export interface NotificationTemplateDTO {
  id: number;
  event: NotificationEvent;
  channel: NotificationChannel;
  /** Email only; empty for WhatsApp. */
  subject: string;
  body: string;
  isActive: boolean;
  updatedAt: number;
}

const variablesOk = (value: string) => unknownVariables(value).length === 0;
const variablesMessage = (value: string) =>
  `Unknown variable: ${unknownVariables(value).map((n) => `{{${n}}}`).join(", ")}. Use only the variables listed.`;

export const notificationTemplateUpdateSchema = z.object({
  subject: z
    .string()
    .trim()
    .max(200, "Keep the subject under 200 characters.")
    .refine((v) => !/[\r\n]/.test(v), "The subject must be one line.")
    .refine(variablesOk, { error: (issue) => variablesMessage(String(issue.input)) })
    .optional(),
  body: z
    .string()
    .trim()
    .min(1, "Write the message.")
    .max(2000, "Keep the message under 2,000 characters.")
    .refine(variablesOk, { error: (issue) => variablesMessage(String(issue.input)) })
    .optional(),
  isActive: z.boolean().optional(),
});
export type NotificationTemplateUpdateInput = z.infer<typeof notificationTemplateUpdateSchema>;

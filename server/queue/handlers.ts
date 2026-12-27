import { getDb } from "../db/client";
import { processImageJob, type ImageJobPayload } from "../services/images";
import { processMetaCapiJob, type MetaCapiJobPayload } from "../services/meta-capi";
import type { ExpireUnpaidPayload } from "../services/orders";
import { expireUnpaidOrders } from "../services/payments";
import { processProductImportJob, type ImportJobPayload } from "../services/product-csv";
import { processTemplateJob } from "../services/whatsapp-settings";
import { processNotifySendJob, type NotifySendPayload } from "../services/whatsapp";
import type { JobHandlers } from "./types";

/**
 * Every job type the worker can run. Later phases add handlers here
 * (courier.sync).
 */
export const jobHandlers: JobHandlers = {
  "image.process": (payload: ImageJobPayload) => processImageJob(getDb(), payload),
  "notify.send": (payload: NotifySendPayload) => processNotifySendJob(payload),
  // FR-10.1: WhatsApp message templates: new wording is sent for approval, and approvals are looked up later.
  "whatsapp.create_templates": () => processTemplateJob(getDb(), "create"),
  "whatsapp.sync_templates": () => processTemplateJob(getDb(), "sync"),
  // FR-A2.5: product CSV import; safe to retry (rows already matching change nothing).
  "products.import": (payload: ImportJobPayload) => processProductImportJob(getDb(), payload),
  // D1: the job is queued for each online order 60 minutes ahead; it sweeps every overdue order.
  "orders.expire_unpaid": (payload: ExpireUnpaidPayload) => {
    expireUnpaidOrders(getDb(), Math.max(Date.now(), payload.dueAt ?? 0));
  },
  // NFR-11: Server-side Meta Conversions API delivery (with retry/backoff).
  "meta.capi": (payload: MetaCapiJobPayload) => processMetaCapiJob(getDb(), payload),
};

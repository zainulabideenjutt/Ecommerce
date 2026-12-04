import { getDb } from "../db/client";
import { processImageJob, type ImageJobPayload } from "../services/images";
import { processNotifySendJob, type NotifySendPayload } from "../services/whatsapp";
import type { JobHandlers } from "./types";

/**
 * Every job type the worker can run. Later phases add handlers here
 * (courier.sync, products.import, orders.expire_unpaid).
 */
export const jobHandlers: JobHandlers = {
  "image.process": (payload: ImageJobPayload) => processImageJob(getDb(), payload),
  "notify.send": (payload: NotifySendPayload) => processNotifySendJob(payload),
};

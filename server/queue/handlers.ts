import { getDb } from "../db/client";
import { processImageJob, type ImageJobPayload } from "../services/images";
import type { JobHandlers } from "./types";

/**
 * Every job type the worker can run. Later phases add handlers here
 * (notify.send, courier.sync, products.import, orders.expire_unpaid).
 */
export const jobHandlers: JobHandlers = {
  "image.process": (payload: ImageJobPayload) => processImageJob(getDb(), payload),
};

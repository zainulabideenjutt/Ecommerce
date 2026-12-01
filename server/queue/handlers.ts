import type { JobHandlers } from "./types";

/**
 * Every job type the worker can run. Later phases add handlers here
 * (image.process, notify.send, courier.sync, products.import, orders.expire_unpaid).
 */
export const jobHandlers: JobHandlers = {};

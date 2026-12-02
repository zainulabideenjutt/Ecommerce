import { getDb } from "../db/client";
import { SqliteQueue } from "./sqlite-queue";
import type { Queue } from "./types";

export type * from "./types";

let instance: Queue | undefined;

/** The app-wide queue. Swap the driver here (e.g. BullMQ) without touching callers. */
export function getQueue(): Queue {
  instance ??= new SqliteQueue(getDb());
  return instance;
}

/** Test helper: replace or reset the app-wide queue. */
export function setQueue(queue: Queue | undefined): void {
  instance = queue;
}

import { count, desc } from "drizzle-orm";
import type { Conn, DB } from "../db/client";
import { activityLog } from "../db/schema";

export interface Actor {
  id: string;
  name: string;
}

export interface ActivityInput {
  action: string;
  entityType?: string;
  entityId?: string;
  meta?: Record<string, unknown>;
  ipAddress?: string | null;
}

// FR-A8.2: record an important admin/staff action.
export function logActivity(db: Conn, actor: Actor, input: ActivityInput, now = Date.now()): void {
  db.insert(activityLog)
    .values({
      userId: actor.id,
      userName: actor.name,
      action: input.action,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      meta: input.meta ?? null,
      ipAddress: input.ipAddress ?? null,
      createdAt: now,
    })
    .run();
}

export function listActivity(db: DB, { page = 1, pageSize = 50 }: { page?: number; pageSize?: number } = {}) {
  const items = db
    .select()
    .from(activityLog)
    .orderBy(desc(activityLog.createdAt), desc(activityLog.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .all();
  const total = db.select({ n: count() }).from(activityLog).get()?.n ?? 0;
  return { items, total, page, pageSize };
}

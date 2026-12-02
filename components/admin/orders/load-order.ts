import { notFound } from "next/navigation";
import { getDb } from "@/server/db/client";
import { AppError } from "@/server/lib/errors";
import { adminOrderDetail } from "@/server/services/admin-orders";
import type { AdminOrderDetail } from "@/shared/admin-orders";

/** Server pages: the order for `/admin/orders/[id]`, or the 404 page. */
export function loadAdminOrder(rawId: string): AdminOrderDetail {
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) notFound();
  try {
    return adminOrderDetail(getDb(), id);
  } catch (error) {
    if (error instanceof AppError && error.status === 404) notFound();
    throw error;
  }
}

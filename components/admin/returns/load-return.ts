import { notFound } from "next/navigation";
import { getDb } from "@/server/db/client";
import { AppError } from "@/server/lib/errors";
import { adminReturnDetail } from "@/server/services/returns";
import type { AdminReturnDetail } from "@/shared/returns";

/** Server pages: the request for `/admin/returns/[id]`, or the 404 page. */
export function loadAdminReturn(rawId: string): AdminReturnDetail {
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) notFound();
  try {
    return adminReturnDetail(getDb(), id);
  } catch (error) {
    if (error instanceof AppError && error.status === 404) notFound();
    throw error;
  }
}

import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { t } from "@/i18n";

/** The one error shape every API response uses: { error: { code, message, fields? } }. */
export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string[]>;
  };
}

export class AppError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string[]>,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const notFound = (message = t("errors.notFound")) =>
  new AppError(404, "NOT_FOUND", message);
export const forbidden = (message = t("errors.forbidden")) =>
  new AppError(403, "FORBIDDEN", message);
export const conflict = (code: string, message: string, fields?: Record<string, string[]>) =>
  new AppError(409, code, message, fields);
export const validationError = (fields: Record<string, string[]>) =>
  new AppError(422, "VALIDATION_ERROR", t("errors.validation"), fields);

export function errorBody(code: string, message: string, fields?: Record<string, string[]>): ApiErrorBody {
  return { error: fields ? { code, message, fields } : { code, message } };
}

/** Hono onError handler: maps any thrown error to the standard shape. */
export function handleError(err: Error, c: Context): Response {
  if (err instanceof AppError) {
    return c.json(errorBody(err.code, err.message, err.fields), err.status);
  }
  if (err instanceof HTTPException) {
    // e.g. Hono csrf() rejecting a cross-site form post: same shape and wording as our own 403s.
    if (err.status === 403) return c.json(errorBody("FORBIDDEN", t("errors.forbidden")), 403);
    return c.json(errorBody("HTTP_ERROR", err.message || "Request failed"), err.status);
  }
  console.error("[api] unhandled error", err);
  return c.json(errorBody("INTERNAL_ERROR", t("errors.internal")), 500);
}

export function handleNotFound(c: Context): Response {
  return c.json(errorBody("NOT_FOUND", t("errors.notFound")), 404);
}

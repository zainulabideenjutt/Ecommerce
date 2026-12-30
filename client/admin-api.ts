// Admin screens call the JSON API with this helper. Errors keep the API's
// { error: { code, message, fields } } so forms can show field messages.
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string[]> = {},
  ) {
    super(message);
  }
}

export async function adminFetch<T = unknown>(
  path: string,
  init: { method?: string; json?: unknown; body?: FormData; signal?: AbortSignal } = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/admin${path}`, {
      method: init.method ?? (init.json !== undefined || init.body ? "POST" : "GET"),
      headers: init.json !== undefined ? { "content-type": "application/json" } : undefined,
      body: init.body ?? (init.json !== undefined ? JSON.stringify(init.json) : undefined),
      signal: init.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError(0, "NETWORK_ERROR", "Could not reach the server. Check your internet connection and try again.");
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string; fields?: Record<string, string[]> } } | null;
  if (!res.ok) {
    throw new ApiError(res.status, data?.error?.code ?? "ERROR", data?.error?.message ?? "That didn't work. Try again.", data?.error?.fields);
  }
  return data as T;
}

/** "1,499.50" → 149950 paisa; empty → null; anything else → NaN. */
export function parseRupees(text: string): number | null {
  const clean = text.replace(/[,\s]/g, "").replace(/^rs\.?/i, "");
  if (clean === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return Number.NaN;
  return Math.round(Number(clean) * 100);
}

/** 149950 → "1499.50", 149900 → "1499". */
export function rupeesText(paisa: number | null | undefined): string {
  if (paisa == null) return "";
  return paisa % 100 === 0 ? String(paisa / 100) : (paisa / 100).toFixed(2);
}

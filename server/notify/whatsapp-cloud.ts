// Meta WhatsApp Cloud API client (developers.facebook.com/documentation/business-messaging/whatsapp).
// Only talks HTTP: which template to send, and the saved keys, come from services/whatsapp-settings.ts.

const GRAPH_URL = "https://graph.facebook.com/v27.0";
const TIMEOUT_MS = 10_000;

export interface WhatsAppCredentials {
  phoneNumberId: string;
  businessAccountId: string;
  accessToken: string;
}

export interface CloudPhoneNumber {
  id: string;
  displayPhone: string;
  verifiedName: string | null;
}

export interface CloudTemplate {
  name: string;
  language: string;
  status: string;
  rejectedReason: string | null;
}

export type TemplateParameter = { type: "text"; text: string; parameter_name?: string };
export type TemplateComponent =
  | { type: "body"; parameters: TemplateParameter[] }
  | { type: "button"; sub_type: "url"; index: "0"; parameters: TemplateParameter[] };

/** Worth trying again: rate limits, outages and "something went wrong" (Meta's error code list). */
const RETRYABLE_CODES = new Set([1, 2, 4, 80007, 130429, 131000, 131016, 131056, 133004]);

export class WhatsAppApiError extends Error {
  constructor(
    message: string,
    /** Meta's error code; 0 when the request never reached Meta. */
    readonly code: number,
    readonly subcode: number | null,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "WhatsAppApiError";
  }
}

interface GraphErrorBody {
  error?: { message?: string; code?: number; error_subcode?: number; error_user_msg?: string; error_data?: { details?: string } };
}

export class WhatsAppCloudClient {
  constructor(private readonly credentials: WhatsAppCredentials) {}

  private async request<T>(path: string, init: { method?: "GET" | "POST"; json?: unknown } = {}): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${GRAPH_URL}/${path}`, {
        method: init.method ?? "GET",
        headers: {
          Authorization: `Bearer ${this.credentials.accessToken}`,
          ...(init.json === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: init.json === undefined ? undefined : JSON.stringify(init.json),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new WhatsAppApiError("WhatsApp could not be reached.", 0, null, true);
    }
    const body = (await res.json().catch(() => null)) as (T & GraphErrorBody) | null;
    if (res.ok && body && !body.error) return body;
    const error = body?.error;
    const code = error?.code ?? 0;
    throw new WhatsAppApiError(
      error?.error_data?.details || error?.error_user_msg || error?.message || `WhatsApp answered with HTTP ${res.status}.`,
      code,
      error?.error_subcode ?? null,
      RETRYABLE_CODES.has(code) || res.status >= 500 || res.status === 429,
    );
  }

  /** The numbers of the saved WhatsApp Business account. */
  async phoneNumbers(): Promise<CloudPhoneNumber[]> {
    const { data } = await this.request<{ data?: { id: string; display_phone_number?: string; verified_name?: string }[] }>(
      `${this.credentials.businessAccountId}/phone_numbers?fields=id,display_phone_number,verified_name&limit=100`,
    );
    return (data ?? []).map((n) => ({ id: n.id, displayPhone: n.display_phone_number ?? "", verifiedName: n.verified_name ?? null }));
  }

  async templates(): Promise<CloudTemplate[]> {
    const found: CloudTemplate[] = [];
    let after = "";
    // 250 templates is Meta's limit for a new business, so a few pages always cover ours.
    for (let page = 0; page < 10; page++) {
      const { data, paging } = await this.request<{
        data?: { name: string; language: string; status: string; rejected_reason?: string }[];
        paging?: { next?: string; cursors?: { after?: string } };
      }>(
        `${this.credentials.businessAccountId}/message_templates?fields=name,language,status,rejected_reason&limit=100${after}`,
      );
      for (const item of data ?? []) {
        const reason = item.rejected_reason && item.rejected_reason !== "NONE" ? item.rejected_reason : null;
        found.push({ name: item.name, language: item.language, status: item.status, rejectedReason: reason });
      }
      if (!paging?.next || !paging.cursors?.after) break;
      after = `&after=${encodeURIComponent(paging.cursors.after)}`;
    }
    return found;
  }

  createTemplate(definition: object): Promise<{ id: string; status: string }> {
    return this.request(`${this.credentials.businessAccountId}/message_templates`, { method: "POST", json: definition });
  }

  /** `to` is an international number without "+", e.g. 923001234567. */
  async sendTemplate(to: string, name: string, language: string, components: TemplateComponent[]): Promise<void> {
    await this.request(`${this.credentials.phoneNumberId}/messages`, {
      method: "POST",
      json: {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "template",
        template: { name, language: { code: language }, components },
      },
    });
  }
}

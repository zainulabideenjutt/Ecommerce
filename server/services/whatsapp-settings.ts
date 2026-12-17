import { createHash } from "node:crypto";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { t, type MessageKey } from "@/i18n";
import { NOTIFICATION_EVENTS, SAMPLE_VARS, type NotificationVars } from "@/shared/notifications";
import type { SettingValues } from "@/shared/settings";
import {
  usedVariables,
  WHATSAPP_LANGUAGE,
  WHATSAPP_MESSAGES,
  whatsappBody,
  whatsappBodyProblem,
  type AdminWhatsAppDTO,
  type WhatsAppConnectionInput,
  type WhatsAppFailureDTO,
  type WhatsAppMessageKey,
  type WhatsAppTemplateDTO,
  type WhatsAppTemplateStatus,
  type WhatsAppTestDTO,
} from "@/shared/whatsapp";
import type { Conn, DB } from "../db/client";
import { jobs, settings } from "../db/schema";
import { decryptSecret, encryptSecret } from "../lib/crypto";
import { AppError, conflict, notFound, validationError } from "../lib/errors";
import {
  WhatsAppApiError,
  WhatsAppCloudClient,
  type TemplateComponent,
  type TemplateParameter,
  type WhatsAppCredentials,
} from "../notify/whatsapp-cloud";
import { getQueue } from "../queue";
import { drainSoon } from "../queue/drain";
import { PermanentJobError } from "../queue/types";
import { logActivity, type Actor } from "./activity-log";
import { resolveTemplate } from "./notifications";
import { getSetting, getSettings, setSettings } from "./settings";
import type { NotifySendPayload, WhatsAppMessage, WhatsAppProvider } from "./whatsapp";

// FR-10.1, D7: connects the store to Meta's WhatsApp Cloud API. The access token is encrypted and never leaves the
// server. Each message is a template on WhatsApp; when its text changes here a new version is sent for approval and
// the approved one stays in use until the new one is accepted.

const TOKEN_KEY = "whatsapp.access_token";
const FAILURE_DAYS = 7;
const MINUTE = 60_000;

type TemplateStates = SettingValues["whatsapp.templates"];
type TemplateState = NonNullable<TemplateStates[WhatsAppMessageKey]>;

interface Meta {
  ipAddress?: string | null;
}

// ── Saved connection ────────────────────────────────────────────────────────

function savedToken(conn: Conn): string {
  const row = conn.select({ value: settings.value }).from(settings).where(eq(settings.key, TOKEN_KEY)).get();
  if (typeof row?.value !== "string") return "";
  try {
    return decryptSecret(row.value);
  } catch {
    return ""; // APP_ENCRYPTION_KEY changed: the token has to be entered again.
  }
}

/** Server-only. Null until both IDs and the token are saved. */
export function getWhatsAppCredentials(conn: Conn): WhatsAppCredentials | null {
  const ids = getSettings(conn, ["whatsapp.phone_number_id", "whatsapp.business_account_id"]);
  const credentials = {
    phoneNumberId: ids["whatsapp.phone_number_id"],
    businessAccountId: ids["whatsapp.business_account_id"],
    accessToken: savedToken(conn),
  };
  return credentials.phoneNumberId && credentials.businessAccountId && credentials.accessToken ? credentials : null;
}

function requireCredentials(conn: Conn): WhatsAppCredentials {
  const credentials = getWhatsAppCredentials(conn);
  if (!credentials) throw conflict("WHATSAPP_NOT_CONNECTED", t("whatsapp.server.notConnected"));
  return credentials;
}

// ── Errors in plain words ───────────────────────────────────────────────────

const ERROR_TEXT: Record<number, MessageKey> = {
  0: "whatsapp.server.error.unreachable",
  10: "whatsapp.server.error.permission",
  190: "whatsapp.server.error.token",
  200: "whatsapp.server.error.permission",
  130429: "whatsapp.server.error.busy",
  131005: "whatsapp.server.error.permission",
  131026: "whatsapp.server.error.notOnWhatsApp",
  131030: "whatsapp.server.error.testNumber",
  131031: "whatsapp.server.error.locked",
  131042: "whatsapp.server.error.payment",
  131056: "whatsapp.server.error.busy",
  132001: "whatsapp.server.error.templateMissing",
  132015: "whatsapp.server.error.templatePaused",
  132016: "whatsapp.server.error.templatePaused",
  133010: "whatsapp.server.error.notRegistered",
};

function errorText(error: WhatsAppApiError): string {
  const key = ERROR_TEXT[error.code];
  return key ? t(key) : t("whatsapp.server.error.other", { message: error.message });
}

const isAccessError = (error: WhatsAppApiError) => [0, 10, 190, 200, 131005, 131031].includes(error.code);

/** Admin screens get a clear message instead of "something went wrong". */
async function forAdmin<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof WhatsAppApiError) throw new AppError(502, "WHATSAPP_ERROR", errorText(error));
    throw error;
  }
}

// ── What the admin page shows ───────────────────────────────────────────────

function desiredBody(conn: Conn, message: WhatsAppMessageKey, storeName: string): { body: string; active: boolean } {
  // Meta writes the text of code messages itself, so there is nothing to compare or edit.
  if (message === "otp") return { body: "", active: true };
  const template = resolveTemplate(conn, message, "whatsapp");
  return { body: whatsappBody(template.body, storeName), active: template.isActive };
}

const STATUS: Record<string, WhatsAppTemplateStatus> = {
  APPROVED: "approved",
  REJECTED: "rejected",
  PAUSED: "paused",
  DISABLED: "paused",
  FAILED: "not_created",
  DELETED: "not_created",
  PENDING_DELETION: "not_created",
};

function bodyProblem(body: string): string | null {
  const problem = whatsappBodyProblem(body);
  return problem ? t(`whatsapp.server.body.${problem}`) : null;
}

function listTemplates(conn: Conn): WhatsAppTemplateDTO[] {
  const storeName = getSetting(conn, "store.name");
  const states = getSetting(conn, "whatsapp.templates");
  return WHATSAPP_MESSAGES.map((message) => {
    const { body, active } = desiredBody(conn, message, storeName);
    const state = states[message];
    const status = !active ? "off" : !state ? "not_created" : (STATUS[state.status] ?? "in_review");
    const changed = active && !!state && state.body !== body;
    return {
      message,
      name: state && status !== "not_created" ? state.name : null,
      status,
      sending: active && !!state?.live,
      changed,
      problem: !active ? null : (bodyProblem(body) ?? (changed ? null : (state?.reason ?? null))),
    };
  });
}

const maskPhone = (phone: string) => phone.replace(/^(\+?\d{5})\d+(\d{3})$/, "$1****$2");

const messageKey = (template: string | undefined): WhatsAppMessageKey | null => {
  const key = template?.startsWith("otp_") ? "otp" : template;
  return WHATSAPP_MESSAGES.find((m) => m === key) ?? null;
};

function listFailures(conn: Conn, now: number): WhatsAppFailureDTO[] {
  return conn
    .select()
    .from(jobs)
    .where(
      and(
        eq(jobs.type, "notify.send"),
        eq(jobs.status, "failed"),
        gt(jobs.updatedAt, now - FAILURE_DAYS * 24 * 60 * MINUTE),
        sql`json_extract(${jobs.payload}, '$.channel') = 'whatsapp'`,
      ),
    )
    .orderBy(desc(jobs.updatedAt), desc(jobs.id))
    .limit(5)
    .all()
    .map((job) => {
      const payload = job.payload as NotifySendPayload;
      return {
        id: job.id,
        message: payload.event === "test" ? null : messageKey(payload.template),
        to: maskPhone(payload.to),
        reason: job.lastError ?? "",
        at: job.updatedAt,
      };
    });
}

export function getAdminWhatsApp(conn: Conn, now = Date.now()): AdminWhatsAppDTO {
  const s = getSettings(conn, [
    "whatsapp.enabled",
    "whatsapp.phone_number_id",
    "whatsapp.business_account_id",
    "whatsapp.connection",
  ]);
  const token = savedToken(conn);
  const connection = s["whatsapp.connection"];
  return {
    connected: !!token && !!connection,
    enabled: s["whatsapp.enabled"] && !!token,
    phoneNumberId: s["whatsapp.phone_number_id"],
    businessAccountId: s["whatsapp.business_account_id"],
    accessTokenMasked: token ? `****${token.slice(-4)}` : null,
    displayPhone: connection?.displayPhone ?? null,
    verifiedName: connection?.verifiedName ?? null,
    checkedAt: connection?.checkedAt ?? null,
    templates: listTemplates(conn),
    failures: listFailures(conn, now),
  };
}

// ── Connecting ──────────────────────────────────────────────────────────────

/** Asks WhatsApp whether the two IDs and the token belong together, and only then saves them. */
export async function connectWhatsApp(
  db: DB,
  actor: Actor,
  input: WhatsAppConnectionInput,
  meta: Meta = {},
): Promise<AdminWhatsAppDTO> {
  const accessToken = input.accessToken || savedToken(db);
  if (!accessToken) throw validationError({ accessToken: [t("whatsapp.server.tokenRequired")] });
  const client = new WhatsAppCloudClient({ ...input, accessToken });

  const numbers = await client.phoneNumbers().catch((error: unknown) => {
    if (!(error instanceof WhatsAppApiError)) throw error;
    if (error.code === 0 || error.retryable) throw new AppError(502, "WHATSAPP_ERROR", errorText(error));
    if (error.code === 100) throw validationError({ businessAccountId: [t("whatsapp.server.accountNotFound")] });
    throw validationError({ accessToken: [errorText(error)] });
  });
  const number = numbers.find((n) => n.id === input.phoneNumberId);
  if (!number) throw validationError({ phoneNumberId: [t("whatsapp.server.numberNotFound")] });

  const now = Date.now();
  db.transaction((tx) => {
    // Templates belong to one WhatsApp account: another account starts with none.
    const sameAccount = getSetting(tx, "whatsapp.business_account_id") === input.businessAccountId;
    setSettings(
      tx,
      {
        "whatsapp.phone_number_id": input.phoneNumberId,
        "whatsapp.business_account_id": input.businessAccountId,
        "whatsapp.connection": { displayPhone: number.displayPhone, verifiedName: number.verifiedName, checkedAt: now },
        ...(sameAccount ? {} : { "whatsapp.templates": {}, "whatsapp.enabled": false }),
      },
      { updatedBy: actor.id, now },
    );
    if (input.accessToken) {
      const row = { value: encryptSecret(input.accessToken), isSecret: true, updatedBy: actor.id, updatedAt: now };
      tx.insert(settings)
        .values({ key: TOKEN_KEY, createdAt: now, ...row })
        .onConflictDoUpdate({ target: settings.key, set: row })
        .run();
    }
    logActivity(tx, actor, {
      action: "settings.whatsapp.connect",
      entityType: "settings",
      entityId: "whatsapp",
      meta: { tokenChanged: !!input.accessToken },
      ipAddress: meta.ipAddress,
    });
  });
  return getAdminWhatsApp(db);
}

export function switchWhatsApp(db: DB, actor: Actor, enabled: boolean, meta: Meta = {}): AdminWhatsAppDTO {
  if (enabled) {
    requireCredentials(db);
    const live = Object.values(getSetting(db, "whatsapp.templates")).some((state) => state?.live);
    if (!live) throw conflict("WHATSAPP_NO_TEMPLATE", t("whatsapp.server.noTemplate"));
  }
  db.transaction((tx) => {
    setSettings(tx, { "whatsapp.enabled": enabled }, { updatedBy: actor.id });
    logActivity(tx, actor, {
      action: enabled ? "settings.whatsapp.on" : "settings.whatsapp.off",
      entityType: "settings",
      entityId: "whatsapp",
      ipAddress: meta.ipAddress,
    });
  });
  return getAdminWhatsApp(db);
}

// ── Templates ───────────────────────────────────────────────────────────────

/** A new text is a new template, because WhatsApp allows an approved one only one edit a day. */
const templateName = (message: WhatsAppMessageKey, body: string) =>
  message === "otp"
    ? "zw_login_code"
    : `zw_${message}_${createHash("sha256").update(body).digest("hex").slice(0, 6)}`;

function templateDefinition(message: WhatsAppMessageKey, name: string, body: string): object {
  if (message === "otp") {
    return {
      name,
      language: WHATSAPP_LANGUAGE,
      category: "authentication",
      components: [
        { type: "body", add_security_recommendation: true },
        { type: "footer", code_expiration_minutes: 5 },
        { type: "buttons", buttons: [{ type: "otp", otp_type: "copy_code", text: "Copy code" }] },
      ],
    };
  }
  const params = usedVariables(body).map((name) => ({ param_name: name, example: SAMPLE_VARS[name] }));
  return {
    name,
    language: WHATSAPP_LANGUAGE,
    category: "utility",
    parameter_format: "named",
    components: [{ type: "body", text: body, ...(params.length ? { example: { body_text_named_params: params } } : {}) }],
  };
}

function saveStates(conn: Conn, change: (states: TemplateStates) => TemplateStates): void {
  conn.transaction((tx) => setSettings(tx, { "whatsapp.templates": change(getSetting(tx, "whatsapp.templates")) }));
}

const ALREADY_EXISTS = 2388024;

/** Creates every template that is missing or whose text changed, then reads what WhatsApp decided. */
export async function createMissingTemplates(db: DB): Promise<void> {
  const client = new WhatsAppCloudClient(requireCredentials(db));
  const storeName = getSetting(db, "store.name");
  const states = getSetting(db, "whatsapp.templates");
  const created = new Set<string>();

  for (const message of WHATSAPP_MESSAGES) {
    const { body, active } = desiredBody(db, message, storeName);
    const state = states[message];
    const exists = state && state.body === body && STATUS[state.status] !== "not_created";
    if (!active || exists || whatsappBodyProblem(body)) continue;

    const name = templateName(message, body);
    const next: TemplateState = { name, body, status: "PENDING", reason: null, live: state?.live ?? null };
    try {
      next.status = (await client.createTemplate(templateDefinition(message, name, body))).status;
    } catch (error) {
      if (!(error instanceof WhatsAppApiError)) throw error;
      if (isAccessError(error) || error.retryable) throw error;
      if (error.subcode !== ALREADY_EXISTS) {
        next.status = "FAILED";
        next.reason = errorText(error);
      }
    }
    if (next.status === "APPROVED") next.live = { name, body };
    if (next.status !== "FAILED") created.add(name);
    saveStates(db, (all) => ({ ...all, [message]: next }));
  }
  await syncTemplates(db, created);
}

/**
 * Reads the approval status of our templates from WhatsApp. `created` names were made a moment ago: they may not be
 * listed yet, which doesn't mean they were deleted.
 */
export async function syncTemplates(db: DB, created: ReadonlySet<string> = new Set()): Promise<void> {
  const client = new WhatsAppCloudClient(requireCredentials(db));
  const found = new Map(
    (await client.templates()).filter((item) => item.language === WHATSAPP_LANGUAGE).map((item) => [item.name, item]),
  );
  let waiting = false;
  saveStates(db, (states) => {
    const next: TemplateStates = {};
    for (const message of WHATSAPP_MESSAGES) {
      const state = states[message];
      if (!state) continue;
      const item = found.get(state.name);
      const status = item?.status ?? (state.status === "FAILED" || created.has(state.name) ? state.status : "DELETED");
      const liveStatus = state.live ? found.get(state.live.name)?.status : undefined;
      next[message] = {
        ...state,
        status,
        reason:
          status === "REJECTED"
            ? t("whatsapp.server.rejected", { reason: rejection(item?.rejectedReason) })
            : status === "FAILED"
              ? state.reason
              : null,
        live:
          status === "APPROVED"
            ? { name: state.name, body: state.body }
            : liveStatus === "APPROVED" || liveStatus === "PAUSED"
              ? state.live
              : null,
      };
      if (!STATUS[status]) waiting = true;
    }
    return next;
  });
  if (waiting) scheduleSync(db);
}

const rejection = (reason: string | null | undefined) => (reason ?? "").toLowerCase().replaceAll("_", " ") || t("whatsapp.server.noReason");

/** Approval usually takes minutes but can take a day: look again later until nothing is in review. */
function scheduleSync(db: DB): void {
  const queued = db
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(eq(jobs.type, "whatsapp.sync_templates"), eq(jobs.status, "pending")))
    .get();
  if (!queued) void getQueue().enqueue("whatsapp.sync_templates", {}, { delayMs: 10 * MINUTE }).catch(() => {});
}

/** Queue job: new wording saved in Notifications goes to WhatsApp for approval. */
export async function processTemplateJob(db: DB, job: "create" | "sync"): Promise<void> {
  if (!getWhatsAppCredentials(db)) return;
  try {
    await (job === "create" ? createMissingTemplates(db) : syncTemplates(db));
  } catch (error) {
    throw asJobError(error);
  }
}

export async function submitTemplates(db: DB, actor: Actor, meta: Meta = {}): Promise<AdminWhatsAppDTO> {
  await forAdmin(() => createMissingTemplates(db));
  logActivity(db, actor, { action: "whatsapp.templates.create", entityType: "settings", entityId: "whatsapp", ipAddress: meta.ipAddress });
  return getAdminWhatsApp(db);
}

export async function refreshTemplates(db: DB): Promise<AdminWhatsAppDTO> {
  await forAdmin(() => syncTemplates(db));
  return getAdminWhatsApp(db);
}

// ── Sending ─────────────────────────────────────────────────────────────────

/** Meta refuses line breaks, tabs and long runs of spaces inside a variable. */
const paramText = (value: string) => value.replace(/\s+/g, " ").trim() || "-";

function components(message: WhatsAppMessageKey, body: string, params: Record<string, string>): TemplateComponent[] {
  if (message === "otp") {
    const code: TemplateParameter[] = [{ type: "text", text: params.code ?? "" }];
    return [
      { type: "body", parameters: code },
      { type: "button", sub_type: "url", index: "0", parameters: code },
    ];
  }
  const parameters = usedVariables(body).map((name): TemplateParameter => ({
    type: "text",
    parameter_name: name,
    text: paramText(params[name] ?? ""),
  }));
  return parameters.length ? [{ type: "body", parameters }] : [];
}

/** A failure that trying again can't fix must not be retried (and paid for) five times. */
function asJobError(error: unknown): Error {
  if (!(error instanceof WhatsAppApiError)) return error instanceof Error ? error : new Error(String(error));
  return error.retryable ? new Error(errorText(error)) : new PermanentJobError(errorText(error));
}

const TEMPLATE_ERRORS = new Set([132001, 132015, 132016]);

export class CloudWhatsAppProvider implements WhatsAppProvider {
  private readonly client: WhatsAppCloudClient;

  constructor(
    private readonly db: DB,
    credentials: WhatsAppCredentials,
  ) {
    this.client = new WhatsAppCloudClient(credentials);
  }

  async sendMessage({ to, template, params = {} }: WhatsAppMessage): Promise<void> {
    const message = messageKey(template);
    if (!message) throw new PermanentJobError(t("whatsapp.server.error.templateMissing"));
    const live = await this.approved(message);
    try {
      await this.client.sendTemplate(to.replace(/\D/g, ""), live.name, WHATSAPP_LANGUAGE, components(message, live.body, params));
    } catch (error) {
      if (error instanceof WhatsAppApiError && TEMPLATE_ERRORS.has(error.code)) await syncTemplates(this.db).catch(() => {});
      throw asJobError(error);
    }
  }

  private async approved(message: WhatsAppMessageKey): Promise<{ name: string; body: string }> {
    const read = () => getSetting(this.db, "whatsapp.templates")[message];
    let state = read();
    if (state?.live) return state.live;
    if (state && !STATUS[state.status]) {
      // Still in review the last time we looked: it may have been approved since.
      await syncTemplates(this.db).catch((error: unknown) => {
        throw asJobError(error);
      });
      state = read();
      if (state?.live) return state.live;
      if (state && !STATUS[state.status]) throw new Error(t("whatsapp.server.error.inReview"));
    }
    throw new PermanentJobError(t("whatsapp.server.error.templateMissing"));
  }
}

/** The real WhatsApp sender, or null when the store isn't connected or sending is switched off. */
export function cloudWhatsAppProvider(db: DB, { ignoreSwitch = false } = {}): CloudWhatsAppProvider | null {
  if (!ignoreSwitch && !getSetting(db, "whatsapp.enabled")) return null;
  const credentials = getWhatsAppCredentials(db);
  return credentials && new CloudWhatsAppProvider(db, credentials);
}

/** True when WhatsApp Cloud API is connected and switched on for automated messages/OTPs. */
export function isWhatsAppOtpEnabled(db: DB): boolean {
  return cloudWhatsAppProvider(db) !== null;
}

// ── Test message ────────────────────────────────────────────────────────────

/** Queues one sample order message. Works before sending is switched on, so it can be checked first. */
export async function sendTestMessage(db: DB, actor: Actor, phone: string, meta: Meta = {}): Promise<number> {
  requireCredentials(db);
  const states = getSetting(db, "whatsapp.templates");
  const event = NOTIFICATION_EVENTS.find((key) => states[key]?.live);
  if (!event) throw conflict("WHATSAPP_NO_TEMPLATE", t("whatsapp.server.noTestTemplate"));
  const params: NotificationVars = { ...SAMPLE_VARS, store_name: getSetting(db, "store.name") };
  const id = await getQueue().enqueue<NotifySendPayload>(
    "notify.send",
    { channel: "whatsapp", event: "test", to: phone, body: states[event]!.live!.body, template: event, params },
    { maxAttempts: 1 },
  );
  logActivity(db, actor, {
    action: "whatsapp.test",
    entityType: "settings",
    entityId: "whatsapp",
    meta: { to: maskPhone(phone) },
    ipAddress: meta.ipAddress,
  });
  drainSoon();
  return id;
}

export function getTestMessage(db: DB, id: number): WhatsAppTestDTO {
  const job = db
    .select()
    .from(jobs)
    .where(and(eq(jobs.id, id), eq(jobs.type, "notify.send"), sql`json_extract(${jobs.payload}, '$.event') = 'test'`))
    .get();
  if (!job) throw notFound();
  if (job.status === "failed") return { status: "failed", reason: job.lastError };
  return { status: job.status === "done" ? "sent" : "sending", reason: null };
}

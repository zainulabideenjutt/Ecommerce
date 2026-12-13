"use client";

import ChevronRight from "lucide-react/icons/chevron-right";
import ExternalLink from "lucide-react/icons/external-link";
import Info from "lucide-react/icons/info";
import Lock from "lucide-react/icons/lock";
import MessageCircle from "lucide-react/icons/message-circle";
import RefreshCw from "lucide-react/icons/refresh-cw";
import Send from "lucide-react/icons/send";
import TriangleAlert from "lucide-react/icons/triangle-alert";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ApiError } from "@/client/admin-api";
import { adminWhatsAppApi } from "@/client/admin-notifications";
import { FormField } from "@/components/admin/form-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/shared/format";
import { displayPhone } from "@/shared/phone";
import {
  WHATSAPP_LANGUAGE,
  whatsappConnectionSchema,
  whatsappTestSchema,
  type AdminWhatsAppDTO,
  type WhatsAppMessageKey,
  type WhatsAppTemplateDTO,
  type WhatsAppTemplateStatus,
} from "@/shared/whatsapp";
import { eventLabel } from "./notification-parts";

function messageLabel(message: WhatsAppMessageKey): string {
  return message === "otp" ? t("whatsapp.ui.templates.otpLabel") : eventLabel(message);
}

function statusBadgeClass(status: WhatsAppTemplateStatus): string {
  switch (status) {
    case "approved":
      return "bg-brand-container text-brand-container-foreground";
    case "in_review":
      return "bg-warning-soft text-warning-soft-foreground";
    case "rejected":
    case "paused":
      return "bg-destructive/15 text-destructive";
    case "not_created":
    case "off":
      return "bg-surface-mid text-muted-foreground";
  }
}

function accountLine(state: AdminWhatsAppDTO): string {
  const parts = [
    state.verifiedName,
    state.displayPhone ? displayPhone(state.displayPhone) : null,
    state.checkedAt ? t("whatsapp.ui.checkedAt", { time: formatDateTime(state.checkedAt) }) : null,
  ].filter(Boolean);
  return parts.join(" · ");
}

// Summary card at the top of Settings → Notifications linking to the WhatsApp connection page.
export function WhatsAppStatusBanner({ whatsapp }: { whatsapp: AdminWhatsAppDTO }) {
  const statusLabel = !whatsapp.connected
    ? t("whatsapp.ui.status.notConnected")
    : whatsapp.enabled
      ? t("whatsapp.ui.status.connected")
      : t("whatsapp.ui.status.paused");

  const account = [whatsapp.verifiedName, whatsapp.displayPhone].filter(Boolean).join(" · ") || whatsapp.phoneNumberId;
  const hint = !whatsapp.connected
    ? t("whatsapp.ui.banner.notConnectedHint")
    : whatsapp.enabled
      ? t("whatsapp.ui.banner.sendingHint", { account })
      : t("whatsapp.ui.banner.pausedHint", { account });

  return (
    <Card className="mb-6" data-testid="whatsapp-status-banner">
      <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3.5">
          <span
            aria-hidden
            className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand"
          >
            <MessageCircle className="size-5" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold">{t("whatsapp.ui.card.title")}</h2>
              <Badge
                className={cn(
                  !whatsapp.connected
                    ? "bg-surface-mid text-muted-foreground"
                    : whatsapp.enabled
                      ? "bg-brand-container text-brand-container-foreground"
                      : "bg-warning-soft text-warning-soft-foreground",
                )}
              >
                {statusLabel}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
          </div>
        </div>
        <Button variant={whatsapp.connected ? "outline" : "default"} asChild className="shrink-0">
          <Link href="/admin/settings/notifications/whatsapp">
            {whatsapp.connected ? t("whatsapp.ui.banner.manage") : t("whatsapp.ui.banner.connect")}
            <ChevronRight aria-hidden className="size-4" />
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}

// FR-10.1, D7: WhatsApp Cloud API connection, template sync, test message and recent failures
// (Stitch: "Zain Wear — Admin WhatsApp Connection").
export function WhatsAppConnectionForm({ initial }: { initial: AdminWhatsAppDTO }) {
  const [state, setState] = useState<AdminWhatsAppDTO>(initial);
  const [phoneNumberId, setPhoneNumberId] = useState(initial.phoneNumberId);
  const [businessAccountId, setBusinessAccountId] = useState(initial.businessAccountId);
  const [accessToken, setAccessToken] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [connectError, setConnectError] = useState<string | null>(null);

  const [toggling, setToggling] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [templateAction, setTemplateAction] = useState<"create" | "refresh" | null>(null);

  const [testPhone, setTestPhone] = useState("");
  const [testError, setTestError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  const hasApprovedTemplate = state.templates.some((tpl) => tpl.sending);

  async function handleToggle(enabled: boolean) {
    setToggling(true);
    try {
      const next = await adminWhatsAppApi.setEnabled(enabled);
      setState(next);
      toast.success(t(enabled ? "whatsapp.ui.enabledToast" : "whatsapp.ui.disabledToast"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("content.ui.error"));
    } finally {
      setToggling(false);
    }
  }

  async function handleConnect(e: FormEvent) {
    e.preventDefault();
    setFieldErrors({});
    setConnectError(null);

    const parsed = whatsappConnectionSchema.safeParse({
      phoneNumberId,
      businessAccountId,
      accessToken: accessToken.trim() || undefined,
    });
    if (!parsed.success) {
      const nextFields: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "_");
        (nextFields[key] ??= []).push(issue.message);
      }
      setFieldErrors(nextFields);
      return;
    }

    setConnecting(true);
    try {
      const next = await adminWhatsAppApi.connect(parsed.data);
      setState(next);
      setPhoneNumberId(next.phoneNumberId);
      setBusinessAccountId(next.businessAccountId);
      setAccessToken("");
      toast.success(t("whatsapp.ui.connection.saved"));
    } catch (err) {
      if (err instanceof ApiError) {
        setFieldErrors(err.fields);
        if (!Object.keys(err.fields).length) setConnectError(err.message);
      } else {
        setConnectError(t("content.ui.error"));
      }
    } finally {
      setConnecting(false);
    }
  }

  async function handleTemplates(kind: "create" | "refresh") {
    setTemplateAction(kind);
    try {
      const next =
        kind === "create"
          ? await adminWhatsAppApi.createTemplates()
          : await adminWhatsAppApi.refreshTemplates();
      setState(next);
      toast.success(t(kind === "create" ? "whatsapp.ui.templates.created" : "whatsapp.ui.templates.refreshed"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("content.ui.error"));
    } finally {
      setTemplateAction(null);
    }
  }

  async function handleSendTest(e: FormEvent) {
    e.preventDefault();
    setTestError(null);

    const parsed = whatsappTestSchema.safeParse({ phone: testPhone });
    if (!parsed.success) {
      setTestError(parsed.error.issues[0]?.message ?? t("content.ui.error"));
      return;
    }

    setTesting(true);
    try {
      const { id } = await adminWhatsAppApi.sendTest(parsed.data.phone);
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 400));
        const res = await adminWhatsAppApi.testResult(id);
        if (res.status === "sent") {
          toast.success(t("whatsapp.ui.test.sent", { phone: displayPhone(parsed.data.phone) }));
          return;
        }
        if (res.status === "failed") {
          setTestError(res.reason ?? t("content.ui.error"));
          return;
        }
      }
      toast.success(t("whatsapp.ui.test.sent", { phone: displayPhone(parsed.data.phone) }));
    } catch (err) {
      setTestError(err instanceof Error ? err.message : t("content.ui.error"));
    } finally {
      setTesting(false);
    }
  }

  const statusText = !state.connected
    ? t("whatsapp.ui.status.notConnected")
    : state.enabled
      ? t("whatsapp.ui.status.connected")
      : t("whatsapp.ui.status.paused");

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      <div className="flex min-w-0 flex-col gap-6 lg:col-span-8">
        {/* 1. Status Card */}
        <Card data-testid="whatsapp-status-card">
          <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3.5">
              <span
                aria-hidden
                className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand"
              >
                <MessageCircle className="size-5" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-base font-semibold">{t("whatsapp.ui.card.title")}</h2>
                  <Badge
                    className={cn(
                      !state.connected
                        ? "bg-surface-mid text-muted-foreground"
                        : state.enabled
                          ? "bg-brand-container text-brand-container-foreground"
                          : "bg-warning-soft text-warning-soft-foreground",
                    )}
                  >
                    {statusText}
                  </Badge>
                </div>
                <p className="mt-1 text-sm text-muted-foreground tabular-nums">
                  {state.connected ? accountLine(state) : t("whatsapp.ui.banner.notConnectedHint")}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-between gap-3 border-t pt-3 sm:justify-end sm:border-t-0 sm:pt-0">
              <Label htmlFor="whatsapp-enabled-switch" className="text-sm font-medium">
                {t("whatsapp.ui.toggleLabel")}
              </Label>
              <Switch
                id="whatsapp-enabled-switch"
                checked={state.enabled}
                disabled={toggling || (!state.enabled && (!state.connected || !hasApprovedTemplate))}
                onCheckedChange={(v) => void handleToggle(v)}
              />
            </div>
          </CardContent>
        </Card>

        {/* 2. Connection Details Card */}
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{t("whatsapp.ui.connection.title")}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form noValidate onSubmit={(e) => void handleConnect(e)} className="flex flex-col gap-5">
              <FieldGroup>
                <FormField
                  id="whatsapp-phone-number-id"
                  label={t("whatsapp.ui.connection.phoneNumberId")}
                  errors={fieldErrors.phoneNumberId}
                >
                  <Input
                    id="whatsapp-phone-number-id"
                    inputMode="numeric"
                    autoComplete="off"
                    className="tabular-nums"
                    value={phoneNumberId}
                    placeholder={t("whatsapp.ui.connection.phoneNumberIdPlaceholder")}
                    aria-invalid={Boolean(fieldErrors.phoneNumberId?.length) || undefined}
                    onChange={(e) => setPhoneNumberId(e.target.value)}
                  />
                </FormField>

                <FormField
                  id="whatsapp-business-account-id"
                  label={t("whatsapp.ui.connection.businessAccountId")}
                  errors={fieldErrors.businessAccountId}
                >
                  <Input
                    id="whatsapp-business-account-id"
                    inputMode="numeric"
                    autoComplete="off"
                    className="tabular-nums"
                    value={businessAccountId}
                    placeholder={t("whatsapp.ui.connection.businessAccountIdPlaceholder")}
                    aria-invalid={Boolean(fieldErrors.businessAccountId?.length) || undefined}
                    onChange={(e) => setBusinessAccountId(e.target.value)}
                  />
                </FormField>

                <FormField
                  id="whatsapp-access-token"
                  label={t("whatsapp.ui.connection.accessToken")}
                  errors={fieldErrors.accessToken}
                >
                  <Input
                    id="whatsapp-access-token"
                    type="password"
                    autoComplete="new-password"
                    value={accessToken}
                    placeholder={
                      state.accessTokenMasked
                        ? t("whatsapp.ui.connection.tokenKeepPlaceholder", { masked: state.accessTokenMasked })
                        : t("whatsapp.ui.connection.tokenNewPlaceholder")
                    }
                    aria-invalid={Boolean(fieldErrors.accessToken?.length) || undefined}
                    onChange={(e) => setAccessToken(e.target.value)}
                  />
                  <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Lock aria-hidden className="size-3.5 shrink-0" />
                    <span>{t("whatsapp.ui.connection.encryptedHint")}</span>
                  </p>
                </FormField>
              </FieldGroup>

              {connectError ? (
                <p role="alert" className="text-sm font-medium text-destructive">
                  {connectError}
                </p>
              ) : null}

              <div>
                <Button type="submit" disabled={connecting}>
                  {connecting ? <Spinner /> : null}
                  {connecting ? t("whatsapp.ui.connection.saving") : t("whatsapp.ui.connection.save")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* 3. Message Templates Card */}
        <Card data-testid="whatsapp-templates-card">
          <CardHeader>
            <CardTitle>
              <h2>{t("whatsapp.ui.templates.title")}</h2>
            </CardTitle>
            <CardDescription>{t("whatsapp.ui.templates.description")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                disabled={!state.connected || templateAction !== null}
                onClick={() => void handleTemplates("create")}
              >
                {templateAction === "create" ? <Spinner /> : null}
                {templateAction === "create" ? t("whatsapp.ui.templates.creating") : t("whatsapp.ui.templates.create")}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!state.connected || templateAction !== null}
                onClick={() => void handleTemplates("refresh")}
              >
                {templateAction === "refresh" ? <Spinner /> : <RefreshCw aria-hidden />}
                {templateAction === "refresh" ? t("whatsapp.ui.templates.refreshing") : t("whatsapp.ui.templates.refresh")}
              </Button>
            </div>

            {/* Desktop table (lg+) */}
            <div className="hidden overflow-hidden rounded-lg bg-surface lg:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("whatsapp.ui.templates.colMessage")}</TableHead>
                    <TableHead>{t("whatsapp.ui.templates.colName")}</TableHead>
                    <TableHead>{t("whatsapp.ui.templates.colLanguage")}</TableHead>
                    <TableHead>{t("whatsapp.ui.templates.colStatus")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {state.templates.map((tpl) => (
                    <TemplateDesktopRow key={tpl.message} tpl={tpl} />
                  ))}
                </TableBody>
              </Table>
            </div>

            {/* Mobile/tablet cards (< lg) */}
            <ul className="divide-y rounded-lg bg-surface px-3 lg:hidden" aria-label={t("whatsapp.ui.templates.title")}>
              {state.templates.map((tpl) => (
                <TemplateMobileRow key={tpl.message} tpl={tpl} />
              ))}
            </ul>
          </CardContent>
        </Card>

        {/* 4. Send a Test Message Card */}
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{t("whatsapp.ui.test.title")}</h2>
            </CardTitle>
            <CardDescription>{t("whatsapp.ui.test.description")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <form noValidate onSubmit={(e) => void handleSendTest(e)} className="flex flex-col gap-3 sm:flex-row sm:items-start">
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="whatsapp-test-phone" className="sr-only">
                  {t("whatsapp.ui.test.phoneLabel")}
                </Label>
                <Input
                  id="whatsapp-test-phone"
                  type="tel"
                  inputMode="tel"
                  value={testPhone}
                  disabled={!state.connected || testing}
                  placeholder={t("whatsapp.ui.test.placeholder")}
                  aria-invalid={testError ? true : undefined}
                  onChange={(e) => setTestPhone(e.target.value)}
                />
              </div>
              <Button type="submit" disabled={!state.connected || testing} className="shrink-0">
                {testing ? <Spinner /> : <Send aria-hidden />}
                {testing ? t("whatsapp.ui.test.sending") : t("whatsapp.ui.test.send")}
              </Button>
            </form>
            {testError ? (
              <p role="alert" className="text-xs font-medium text-destructive">
                {testError}
              </p>
            ) : null}
          </CardContent>
        </Card>

        {/* 5. Recent Failures Card (when any failed in the last 7 days) */}
        {state.failures.length > 0 ? (
          <Card data-testid="whatsapp-failures-card">
            <CardHeader>
              <CardTitle>
                <h2>{t("whatsapp.ui.failures.title")}</h2>
              </CardTitle>
              <CardDescription>{t("whatsapp.ui.failures.description")}</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="divide-y rounded-lg bg-surface px-3">
                {state.failures.map((f) => (
                  <li key={f.id} className="flex flex-col gap-1 px-2 py-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-2 font-medium">
                        <TriangleAlert aria-hidden className="size-4 shrink-0 text-destructive" />
                        <span>{f.message ? messageLabel(f.message) : t("whatsapp.ui.failures.testLabel")}</span>
                        <span className="text-xs text-muted-foreground tabular-nums">→ {f.to}</span>
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums">{formatDateTime(f.at)}</span>
                    </div>
                    <p className="pl-6 text-xs text-muted-foreground">{f.reason}</p>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ) : null}
      </div>

      {/* Side Column */}
      <aside className="flex flex-col gap-4 lg:sticky lg:top-24 lg:col-span-4">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{t("whatsapp.ui.guide.title")}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <ol className="flex flex-col gap-3.5 text-sm">
              {(["step1", "step2", "step3", "step4"] as const).map((step, index) => (
                <li key={step} className="flex items-start gap-3">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-mid text-xs font-semibold text-muted-foreground">
                    {index + 1}
                  </span>
                  <span className="pt-0.5 leading-snug">{t(`whatsapp.ui.guide.${step}`)}</span>
                </li>
              ))}
            </ol>
            <div className="border-t pt-4">
              <a
                href="https://developers.facebook.com"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand underline-offset-4 hover:underline lg:min-h-0"
              >
                <span>{t("whatsapp.ui.guide.openMeta")}</span>
                <ExternalLink aria-hidden className="size-3.5" />
              </a>
            </div>
          </CardContent>
        </Card>

        <div className="flex items-start gap-3 rounded-xl bg-warning-soft p-4 text-sm text-warning-soft-foreground">
          <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
          <p>{t("whatsapp.ui.guide.feeNote")}</p>
        </div>
      </aside>
    </div>
  );
}

function TemplateNotes({ tpl }: { tpl: WhatsAppTemplateDTO }) {
  return (
    <>
      {tpl.problem ? <p className="mt-1 text-xs text-destructive">{tpl.problem}</p> : null}
      {tpl.changed ? <p className="mt-1 text-xs text-warning-soft-foreground">{t("whatsapp.ui.templates.changedNote")}</p> : null}
      {tpl.sending && tpl.status !== "approved" ? (
        <p className="mt-1 text-xs text-muted-foreground">{t("whatsapp.ui.templates.sendingPrevious")}</p>
      ) : null}
    </>
  );
}

function TemplateDesktopRow({ tpl }: { tpl: WhatsAppTemplateDTO }) {
  return (
    <TableRow data-testid={`wa-template-row-${tpl.message}`}>
      <TableCell className="align-top font-medium whitespace-normal">
        <div>{messageLabel(tpl.message)}</div>
        <TemplateNotes tpl={tpl} />
      </TableCell>
      <TableCell className="align-top font-mono text-xs text-muted-foreground">{tpl.name ?? "—"}</TableCell>
      <TableCell className="align-top text-xs text-muted-foreground">{WHATSAPP_LANGUAGE}</TableCell>
      <TableCell className="align-top">
        <Badge className={statusBadgeClass(tpl.status)}>{t(`whatsapp.ui.templateStatus.${tpl.status}`)}</Badge>
      </TableCell>
    </TableRow>
  );
}

function TemplateMobileRow({ tpl }: { tpl: WhatsAppTemplateDTO }) {
  return (
    <li className="flex flex-col gap-1 px-1 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">{messageLabel(tpl.message)}</span>
        <Badge className={statusBadgeClass(tpl.status)}>{t(`whatsapp.ui.templateStatus.${tpl.status}`)}</Badge>
      </div>
      <div className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
        <span>{tpl.name ?? "—"}</span>
        <span>· {WHATSAPP_LANGUAGE}</span>
      </div>
      <TemplateNotes tpl={tpl} />
    </li>
  );
}

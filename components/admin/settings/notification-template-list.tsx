"use client";

import Bell from "lucide-react/icons/bell";
import ChevronRight from "lucide-react/icons/chevron-right";
import Mail from "lucide-react/icons/mail";
import MessageCircle from "lucide-react/icons/message-circle";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { adminNotificationsApi } from "@/client/admin-notifications";
import { Switch } from "@/components/ui/switch";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import {
  NOTIFICATION_EVENTS,
  NOTIFICATION_VARIABLES,
  type NotificationTemplateDTO,
} from "@/shared/notifications";
import { channelLabel, chipClass, eventLabel, eventWhen, VariableText } from "./notification-parts";

// FR-A6.5. Built from the Stitch screen "Zain Wear — Admin Notification Settings": one card per event,
// a WhatsApp and an Email row each (preview, on/off switch, Edit), and a variables panel.
export function NotificationTemplateList({ templates }: { templates: NotificationTemplateDTO[] }) {
  const [rows, setRows] = useState(templates);
  const [busy, setBusy] = useState<number | null>(null);

  async function toggle(row: NotificationTemplateDTO, isActive: boolean) {
    const names = { event: eventLabel(row.event), channel: channelLabel(row.channel) };
    setBusy(row.id);
    setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, isActive } : r)));
    try {
      const { template } = await adminNotificationsApi.update(row.id, { isActive });
      setRows((prev) => prev.map((r) => (r.id === row.id ? template : r)));
      toast.success(t(isActive ? "notifications.ui.turnedOn" : "notifications.ui.turnedOff", names));
    } catch (e) {
      setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, isActive: !isActive } : r)));
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      <div className="flex min-w-0 flex-col gap-4 lg:col-span-8">
        {NOTIFICATION_EVENTS.map((event) => {
          const eventRows = rows.filter((r) => r.event === event);
          return (
            <section
              key={event}
              aria-labelledby={`event-${event}`}
              data-testid={`event-${event}`}
              className="overflow-hidden rounded-xl border bg-card"
            >
              <div className="border-b px-5 py-4">
                <h2 id={`event-${event}`} className="text-base font-semibold">
                  {eventLabel(event)}
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">{eventWhen(event)}</p>
              </div>
              <div className="divide-y">
                {eventRows.map((row) => {
                  const names = { event: eventLabel(row.event), channel: channelLabel(row.channel) };
                  const Icon = row.channel === "whatsapp" ? MessageCircle : row.channel === "push" ? Bell : Mail;
                  const hasSubject = row.channel === "email" || row.channel === "push";
                  return (
                    <div
                      key={row.id}
                      data-testid={`template-${row.event}-${row.channel}`}
                      className="flex flex-col justify-between gap-3 px-5 py-3.5 sm:flex-row sm:items-center"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <span
                          aria-hidden
                          className={cn(
                            "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg",
                            row.channel === "whatsapp" || row.channel === "push"
                              ? "bg-brand-soft text-brand"
                              : "bg-surface-mid text-muted-foreground",
                          )}
                        >
                          <Icon className="size-[18px]" />
                        </span>
                        <div className={cn("min-w-0 flex-1", !row.isActive && "opacity-60")}>
                          <span className="block text-xs font-semibold">{channelLabel(row.channel)}</span>
                          {hasSubject ? (
                            <>
                              <p className="mt-0.5 truncate text-sm font-medium">
                                <VariableText text={row.subject} />
                              </p>
                              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                <VariableText text={row.body.replace(/\s*\n+\s*/g, " ")} chip="px-1" />
                              </p>
                            </>
                          ) : (
                            <p className="mt-0.5 truncate text-sm text-muted-foreground">
                              <VariableText text={row.body.replace(/\s*\n+\s*/g, " ")} />
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center justify-end gap-2">
                        <span className="flex min-h-11 min-w-11 items-center justify-center">
                          <Switch
                            checked={row.isActive}
                            disabled={busy === row.id}
                            onCheckedChange={(checked) => void toggle(row, checked)}
                            aria-label={t("notifications.ui.toggleLabel", names)}
                          />
                        </span>
                        <Link
                          href={`/admin/settings/notifications/${row.id}`}
                          aria-label={t("notifications.ui.editLabel", names)}
                          className="inline-flex min-h-11 items-center gap-1 rounded-lg px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-mid hover:text-foreground"
                        >
                          <span>{t("notifications.ui.edit")}</span>
                          <ChevronRight aria-hidden className="size-4" />
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      <aside className="lg:sticky lg:top-24 lg:col-span-4">
        <div className="rounded-xl border bg-card p-5">
          <h2 className="mb-4 text-sm font-semibold">{t("notifications.ui.variablesTitle")}</h2>
          <ul className="flex flex-col gap-3">
            {NOTIFICATION_VARIABLES.map((name) => (
              <li key={name} className="flex flex-col gap-0.5">
                <code className={cn(chipClass, "w-fit")}>{`{{${name}}}`}</code>
                <span className="text-xs text-muted-foreground">{t(`notifications.ui.var.${name}`)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-5 border-t pt-4 text-xs leading-relaxed text-muted-foreground">{t("notifications.ui.queueNote")}</p>
        </div>
      </aside>
    </div>
  );
}

"use client";

import Mail from "lucide-react/icons/mail";
import MailOpen from "lucide-react/icons/mail-open";
import Inbox from "lucide-react/icons/inbox";
import Phone from "lucide-react/icons/phone";
import Trash2 from "lucide-react/icons/trash-2";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { adminContentApi } from "@/client/admin-content";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { ContactMessageRow } from "@/shared/content";
import { formatDateTime } from "@/shared/format";
import { displayPhone } from "@/shared/phone";

// Contact-form messages (FR-11.1): newest first. Reply on WhatsApp or by phone, then mark read.
export function MessageInbox({ messages, unreadOnly }: { messages: ContactMessageRow[]; unreadOnly: boolean }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<number | null>(null);

  async function toggleRead(m: ContactMessageRow) {
    setBusyId(m.id);
    try {
      await adminContentApi.markMessage(m.id, !m.isRead);
      toast.success(m.isRead ? t("content.ui.messages.markedUnread") : t("content.ui.messages.markedRead"));
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("content.ui.error"));
    } finally {
      setBusyId(null);
    }
  }

  if (messages.length === 0) {
    return (
      <Empty className="bg-surface">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Inbox />
          </EmptyMedia>
          <EmptyTitle>{unreadOnly ? t("content.ui.messages.emptyUnreadTitle") : t("content.ui.messages.emptyTitle")}</EmptyTitle>
          <EmptyDescription>{unreadOnly ? t("content.ui.messages.emptyUnreadBody") : t("content.ui.messages.emptyBody")}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <ul className="flex flex-col gap-3" aria-label={t("content.ui.messages.title")}>
      {messages.map((m) => (
        <li
          key={m.id}
          data-testid={`message-${m.id}`}
          data-read={m.isRead ? "true" : "false"}
          className={cn("flex flex-col gap-3 rounded-xl bg-card shadow-card p-4", !m.isRead && "border-brand/40 bg-brand-soft/30")}
        >
          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
            <div className="flex min-w-0 flex-col">
              <p className="flex flex-wrap items-center gap-2 font-medium">
                {m.name}
                {m.isRead ? null : <Badge variant="brand">{t("content.ui.messages.new")}</Badge>}
              </p>
              <p className="text-sm text-muted-foreground tabular-nums">
                {displayPhone(m.phone)}
                {m.email ? (
                  <>
                    {" · "}
                    <a href={`mailto:${m.email}`} className="break-all underline-offset-4 hover:underline">
                      {m.email}
                    </a>
                  </>
                ) : null}
              </p>
            </div>
            <time dateTime={new Date(m.createdAt).toISOString()} className="text-xs text-muted-foreground">
              {formatDateTime(m.createdAt)}
            </time>
          </div>
          <p className="text-sm whitespace-pre-line break-words">{m.message}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <a href={m.whatsappUrl} target="_blank" rel="noopener">
                <WhatsAppIcon className="size-4" />
                {t("content.ui.messages.whatsapp")}
              </a>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a href={m.telUrl}>
                <Phone aria-hidden />
                {t("content.ui.messages.call")}
              </a>
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={busyId === m.id} onClick={() => void toggleRead(m)}>
              {busyId === m.id ? <Spinner /> : m.isRead ? <Mail aria-hidden /> : <MailOpen aria-hidden />}
              {m.isRead ? t("content.ui.messages.markUnread") : t("content.ui.messages.markRead")}
            </Button>
            <ConfirmDialog
              trigger={
                <Button type="button" variant="ghost" size="sm" className="ms-auto text-muted-foreground hover:text-destructive">
                  <Trash2 aria-hidden />
                  {t("content.ui.delete")}
                </Button>
              }
              title={t("content.ui.messages.deleteTitle", { name: m.name })}
              description={t("content.ui.messages.deleteBody")}
              confirmLabel={t("content.ui.messages.deleteConfirm")}
              pendingLabel={t("content.ui.deleting")}
              danger
              onConfirm={async () => {
                await adminContentApi.deleteMessage(m.id);
                toast.success(t("content.ui.messages.deleted"));
                router.refresh();
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function MessageTabs({ unreadOnly, unread }: { unreadOnly: boolean; unread: number }) {
  const tabs = [
    { key: false, href: "/admin/messages", label: t("content.ui.messages.tabAll") },
    { key: true, href: "/admin/messages?unread=1", label: unread ? t("content.ui.messages.tabUnreadCount", { count: unread }) : t("content.ui.messages.tabUnread") },
  ];
  return (
    <nav aria-label={t("content.ui.messages.tabsLabel")} className="mb-4 inline-flex w-fit max-w-full overflow-x-auto rounded-lg bg-muted p-[3px]">
      {tabs.map((tab) => {
        const active = tab.key === unreadOnly;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 shrink-0 items-center rounded-md px-3 text-sm font-medium transition-colors lg:min-h-8",
              active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

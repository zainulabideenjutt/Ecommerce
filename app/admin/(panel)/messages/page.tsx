import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { MessageInbox, MessageTabs } from "@/components/admin/content/message-inbox";
import { Pager } from "@/components/admin/pager";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listContactMessages } from "@/server/services/contact";

export const metadata: Metadata = { title: t("content.ui.messages.title") };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// FR-11.1: messages sent from the /contact form.
export default async function MessagesPage({ searchParams }: Props) {
  const staff = await requireStaffPage();
  if (!can(staff, "content.messages")) return <NoAccess />;
  const sp = await searchParams;
  const unreadOnly = sp.unread === "1";
  const pageNum = Math.max(1, Number.parseInt(typeof sp.page === "string" ? sp.page : "1", 10) || 1);
  const result = listContactMessages(getDb(), { unread: unreadOnly, page: pageNum });
  const pages = Math.max(1, Math.ceil(result.total / result.pageSize));
  const href = (p: number) => `/admin/messages?${new URLSearchParams({ ...(unreadOnly ? { unread: "1" } : {}), page: String(p) })}`;

  return (
    <>
      <PageHeader
        title={t("content.ui.messages.title")}
        description={result.unread ? t("content.ui.messages.unreadCount", { count: result.unread }) : t("content.ui.messages.description")}
      />
      <MessageTabs unreadOnly={unreadOnly} unread={result.unread} />
      <MessageInbox messages={result.messages} unreadOnly={unreadOnly} />
      <Pager
        label={t("content.ui.messages.pagesLabel")}
        page={result.page}
        pages={pages}
        prev={result.page > 1 ? href(result.page - 1) : undefined}
        next={result.page < pages ? href(result.page + 1) : undefined}
      />
    </>
  );
}

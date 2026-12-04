import ExternalLink from "lucide-react/icons/external-link";
import FileText from "lucide-react/icons/file-text";
import Pencil from "lucide-react/icons/pencil";
import Plus from "lucide-react/icons/plus";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { t } from "@/i18n";
import type { PageRow } from "@/shared/content";
import { formatDate } from "@/shared/format";

// FR-11.1: static pages. System pages (policies, about) come first and can't be deleted.
export function PageList({ pages }: { pages: PageRow[] }) {
  if (pages.length === 0) {
    return (
      <Empty className="bg-surface">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FileText />
          </EmptyMedia>
          <EmptyTitle>{t("content.ui.pages.emptyTitle")}</EmptyTitle>
          <EmptyDescription>{t("content.ui.pages.emptyBody")}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild>
            <Link href="/admin/pages/new">
              <Plus />
              {t("content.ui.pages.add")}
            </Link>
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  return (
    <ul className="divide-y rounded-xl bg-card shadow-card px-4" aria-label={t("content.ui.pages.title")}>
      {pages.map((p) => (
        <li key={p.id} data-testid={`page-row-${p.slug}`} className="flex items-center gap-3 py-3">
          <Link href={`/admin/pages/${p.id}`} className="group flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium underline-offset-4 group-hover:underline">{p.title}</span>
              {p.isSystem ? <Badge variant="secondary">{t("content.ui.pages.system")}</Badge> : null}
              {p.isPublished ? (
                <Badge variant="success">{t("content.ui.pages.published")}</Badge>
              ) : (
                <Badge variant="warning">{t("content.ui.pages.draft")}</Badge>
              )}
            </span>
            <span className="truncate text-xs text-muted-foreground">
              /pages/{p.slug} · {t("content.ui.updated", { date: formatDate(p.updatedAt) })}
            </span>
          </Link>
          {p.isPublished ? (
            <Button variant="ghost" size="icon" asChild>
              <Link href={`/pages/${p.slug}`} target="_blank" aria-label={t("content.ui.pages.viewAria", { title: p.title })}>
                <ExternalLink aria-hidden />
              </Link>
            </Button>
          ) : null}
          <Button variant="ghost" size="icon" asChild>
            <Link href={`/admin/pages/${p.id}`} aria-label={t("content.ui.pages.editAria", { title: p.title })}>
              <Pencil aria-hidden />
            </Link>
          </Button>
        </li>
      ))}
    </ul>
  );
}

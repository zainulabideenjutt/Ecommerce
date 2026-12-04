"use client";

import ArrowDown from "lucide-react/icons/arrow-down";
import ArrowUp from "lucide-react/icons/arrow-up";
import CircleHelp from "lucide-react/icons/circle-help";
import GripVertical from "lucide-react/icons/grip-vertical";
import Pencil from "lucide-react/icons/pencil";
import Plus from "lucide-react/icons/plus";
import Trash2 from "lucide-react/icons/trash-2";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { adminContentApi } from "@/client/admin-content";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { SortableGrid, SortableHandle } from "@/components/admin/sortable-grid";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { t } from "@/i18n";
import type { FaqRow } from "@/shared/content";

// FR-11.1: FAQs in the order shoppers see them. Drag the handle (or use the arrows) to reorder;
// each move saves straight away.
export function FaqManager({ faqs: initial }: { faqs: FaqRow[] }) {
  const router = useRouter();
  const [faqs, setFaqs] = useState(initial);
  const [saving, setSaving] = useState(false);
  useEffect(() => setFaqs(initial), [initial]);

  async function reorder(next: FaqRow[]) {
    const before = faqs;
    setFaqs(next);
    setSaving(true);
    try {
      const res = await adminContentApi.reorderFaqs(next.map((f) => f.id));
      setFaqs(res.faqs);
      toast.success(t("content.ui.faqs.orderSaved"));
    } catch (e) {
      setFaqs(before);
      toast.error(e instanceof Error ? e.message : t("content.ui.error"));
    } finally {
      setSaving(false);
    }
  }

  function move(index: number, by: -1 | 1) {
    const next = [...faqs];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item!);
    void reorder(next);
  }

  if (faqs.length === 0) {
    return (
      <Empty className="bg-surface">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <CircleHelp />
          </EmptyMedia>
          <EmptyTitle>{t("content.ui.faqs.emptyTitle")}</EmptyTitle>
          <EmptyDescription>{t("content.ui.faqs.emptyBody")}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild>
            <Link href="/admin/faqs/new">
              <Plus />
              {t("content.ui.faqs.add")}
            </Link>
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  const byKey = new Map(faqs.map((f) => [String(f.id), f]));
  return (
    <div className="flex flex-col gap-2">
      <p id="faq-order-help" className="text-sm text-muted-foreground">
        {t("content.ui.faqs.orderHelp")}
      </p>
      <SortableGrid
        keys={faqs.map((f) => String(f.id))}
        onReorder={(keys) => void reorder(keys.map((k) => byKey.get(k)!))}
        itemLabel={(k) => byKey.get(k)?.question ?? k}
        aria-label={t("content.ui.faqs.title")}
        aria-describedby="faq-order-help"
        className="grid-cols-1 gap-0 divide-y rounded-xl bg-card shadow-card sm:grid-cols-1 lg:grid-cols-1"
        itemClassName="bg-card first:rounded-t-xl last:rounded-b-xl"
      >
        {(key, index) => {
          const f = byKey.get(key)!;
          return (
            <div data-testid={`faq-row-${f.id}`} className="flex items-center gap-2 px-2 py-2 sm:px-3">
              <SortableHandle aria-label={t("content.ui.faqs.dragAria", { question: f.question })} className="shrink-0 bg-transparent shadow-none" disabled={saving}>
                <GripVertical aria-hidden className="size-4 text-muted-foreground" />
              </SortableHandle>
              <Link href={`/admin/faqs/${f.id}`} className="group flex min-w-0 flex-1 flex-col gap-1 py-1">
                <span className="text-sm font-medium underline-offset-4 group-hover:underline">{f.question}</span>
                <span className="line-clamp-1 text-xs text-muted-foreground">{f.answer}</span>
                {f.isActive ? null : (
                  <Badge variant="warning" className="mt-0.5">
                    {t("content.ui.faqs.hidden")}
                  </Badge>
                )}
              </Link>
              <div className="flex shrink-0 items-center">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={saving || index === 0}
                  aria-label={t("content.ui.faqs.moveUp", { question: f.question })}
                  onClick={() => move(index, -1)}
                  className="hidden sm:inline-flex"
                >
                  <ArrowUp aria-hidden />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={saving || index === faqs.length - 1}
                  aria-label={t("content.ui.faqs.moveDown", { question: f.question })}
                  onClick={() => move(index, 1)}
                  className="hidden sm:inline-flex"
                >
                  <ArrowDown aria-hidden />
                </Button>
                <Button variant="ghost" size="icon" asChild>
                  <Link href={`/admin/faqs/${f.id}`} aria-label={t("content.ui.faqs.editAria", { question: f.question })}>
                    <Pencil aria-hidden />
                  </Link>
                </Button>
                <ConfirmDialog
                  trigger={
                    <Button type="button" variant="ghost" size="icon" aria-label={t("content.ui.faqs.deleteAria", { question: f.question })} className="text-muted-foreground hover:text-destructive">
                      <Trash2 />
                    </Button>
                  }
                  title={t("content.ui.faqs.deleteTitle")}
                  description={f.question}
                  confirmLabel={t("content.ui.faqs.deleteConfirm")}
                  pendingLabel={t("content.ui.deleting")}
                  danger
                  onConfirm={async () => {
                    await adminContentApi.deleteFaq(f.id);
                    toast.success(t("content.ui.faqs.deleted"));
                    setFaqs((list) => list.filter((x) => x.id !== f.id));
                    router.refresh();
                  }}
                />
              </div>
            </div>
          );
        }}
      </SortableGrid>
    </div>
  );
}

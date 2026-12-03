import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { DeleteFaqButton, FaqForm } from "@/components/admin/content/faq-form";
import { BackBar } from "@/components/admin/crumbs";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { findFaq } from "@/server/services/faqs";

export const metadata: Metadata = { title: t("content.ui.faqs.edit") };

export default async function EditFaqPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const faq = findFaq(getDb(), id);
  if (!faq) notFound();

  return (
    <>
      <BackBar href="/admin/faqs" label={t("content.ui.faqs.back")} crumbs={[{ label: t("content.ui.faqs.title"), href: "/admin/faqs" }, { label: t("content.ui.faqs.edit") }]} />
      <PageHeader title={t("content.ui.faqs.edit")} description={faq.question} action={<DeleteFaqButton id={faq.id} question={faq.question} />} />
      <FaqForm key={faq.updatedAt} faq={faq} />
    </>
  );
}

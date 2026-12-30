import type { Metadata } from "next";
import Link from "next/link";
import { StorePageShell } from "@/components/store/orders/order-parts";
import { routes } from "@/components/store/links";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { getDb } from "@/server/db/client";
import { breadcrumbJsonLd, faqJsonLd, serializeJsonLd, shareMetadata } from "@/server/services/seo";
import { listPublicFaqs } from "@/server/services/faqs";
import { getPublicStoreConfig } from "@/server/services/store-config";

export function generateMetadata(): Metadata {
  const title = t("content.ui.store.faqsTitle");
  const description = t("content.ui.store.faqsDescription");
  return { title, description, ...shareMetadata(getDb(), { title, description, path: "/faqs" }) };
}

// FR-11.1: active FAQs in the admin's order.
export default function FaqsPage() {
  const db = getDb();
  const faqs = listPublicFaqs(db);
  const { store } = getPublicStoreConfig(db);
  const crumbsLd = breadcrumbJsonLd([
    { name: t("nav.home"), path: "/" },
    { name: t("nav.faqs") },
  ]);
  const ld = faqs.length > 0 ? [faqJsonLd(faqs), crumbsLd] : crumbsLd;
  return (
    <StorePageShell crumbs={[{ label: t("nav.faqs") }]}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(ld) }} />
      <div className="flex max-w-3xl flex-col gap-6">
        <header className="flex flex-col gap-1">
          <h1 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">{t("content.ui.store.faqsTitle")}</h1>
          <p className="text-sm text-muted-foreground">{t("content.ui.store.faqsDescription")}</p>
        </header>
        {faqs.length ? (
          <section aria-labelledby="faqs-list-heading">
            <h2 id="faqs-list-heading" className="sr-only">{t("content.ui.store.faqsTitle")}</h2>
            <Accordion type="multiple" className="rounded-xl bg-card shadow-card px-4">
            {faqs.map((f) => (
              <AccordionItem key={f.id} value={String(f.id)}>
                <AccordionTrigger className="py-3 text-base">{f.question}</AccordionTrigger>
                <AccordionContent className="text-base/relaxed whitespace-pre-line text-muted-foreground">{f.answer}</AccordionContent>
              </AccordionItem>
            ))}
            </Accordion>
          </section>
        ) : (
          <p className="rounded-xl bg-card shadow-card p-6 text-sm text-muted-foreground">{t("content.ui.store.faqsEmpty")}</p>
        )}
        <section aria-labelledby="faqs-help" className="flex flex-col gap-3 rounded-xl bg-surface p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div>
            <h2 id="faqs-help" className="font-semibold">{t("content.ui.store.stillQuestions")}</h2>
            <p className="text-sm text-muted-foreground">{t("content.ui.store.stillQuestionsBody")}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {store.whatsappUrl ? (
              <Button variant="outline" asChild>
                <a href={store.whatsappUrl} target="_blank" rel="noopener">
                  <WhatsAppIcon className="size-4" />
                  {t("content.ui.store.whatsappUs")}
                </a>
              </Button>
            ) : null}
            <Button asChild>
              <Link href={routes.contact}>{t("nav.contactUs")}</Link>
            </Button>
          </div>
        </section>
      </div>
    </StorePageShell>
  );
}

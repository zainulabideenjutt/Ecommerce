import type { Metadata } from "next";
import Mail from "lucide-react/icons/mail";
import MapPin from "lucide-react/icons/map-pin";
import Phone from "lucide-react/icons/phone";
import { ContactForm } from "@/components/store/content/contact-form";
import { StorePageShell } from "@/components/store/orders/order-parts";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { getDb } from "@/server/db/client";
import { breadcrumbJsonLd, serializeJsonLd, shareMetadata } from "@/server/services/seo";
import { getPublicStoreConfig } from "@/server/services/store-config";
import { displayPhone, telHref } from "@/shared/phone";

export function generateMetadata(): Metadata {
  const title = t("nav.contactUs");
  const description = t("content.ui.store.contactDescription");
  return { title, description, ...shareMetadata(getDb(), { title, description, path: "/contact" }) };
}

const rowClass = "flex min-h-11 items-center gap-3 text-sm underline-offset-4 hover:underline";

// FR-11.1: contact form plus WhatsApp, phone, email and address from store settings.
export default function ContactPage() {
  const { store } = getPublicStoreConfig(getDb());
  const crumbsLd = breadcrumbJsonLd([
    { name: t("nav.home"), path: "/" },
    { name: t("nav.contactUs") },
  ]);
  return (
    <StorePageShell crumbs={[{ label: t("nav.contactUs") }]}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(crumbsLd) }} />
      <div className="flex flex-col gap-1">
        <h1 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">{t("content.ui.store.contactTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("content.ui.store.contactDescription")}</p>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <ContactForm />
        <aside aria-labelledby="contact-other" className="flex flex-col gap-4 rounded-xl bg-surface p-4 sm:p-5">
          <h2 id="contact-other" className="font-semibold">{t("content.ui.store.otherWays")}</h2>
          {store.whatsappUrl ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-muted-foreground">{t("content.ui.store.whatsappLead")}</p>
              <Button asChild className="w-full">
                <a href={store.whatsappUrl} target="_blank" rel="noopener" data-testid="contact-whatsapp">
                  <WhatsAppIcon className="size-4" />
                  {t("content.ui.store.whatsappUs")}
                </a>
              </Button>
            </div>
          ) : null}
          <ul className="flex flex-col">
            {store.phone ? (
              <li>
                <a href={telHref(store.phone)} className={rowClass}>
                  <Phone aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  {displayPhone(store.phone)}
                </a>
              </li>
            ) : null}
            {store.email ? (
              <li>
                <a href={`mailto:${store.email}`} className={`${rowClass} break-all`}>
                  <Mail aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  {store.email}
                </a>
              </li>
            ) : null}
            {store.address ? (
              <li className="flex gap-3 py-2 text-sm">
                <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <span>{store.address}</span>
              </li>
            ) : null}
          </ul>
          <p className="text-xs text-muted-foreground">{t("content.ui.store.replyTime")}</p>
        </aside>
      </div>
    </StorePageShell>
  );
}

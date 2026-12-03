import Link from "next/link";
import Banknote from "lucide-react/icons/banknote";
import Mail from "lucide-react/icons/mail";
import MapPin from "lucide-react/icons/map-pin";
import PackageOpen from "lucide-react/icons/package-open";
import Phone from "lucide-react/icons/phone";
import Truck from "lucide-react/icons/truck";
import { StoreLogo } from "@/components/store/content/store-logo";
import { t, type MessageKey } from "@/i18n";
import { displayPhone, telHref } from "@/shared/phone";
import type { PublicStoreConfig } from "@/shared/settings";
import { companyLinks, helpLinks } from "./links";
import { WhatsAppIcon } from "./whatsapp-icon";

const paymentLabelKeys: Record<PublicStoreConfig["paymentMethods"][number], MessageKey> = {
  cod: "footer.payment.cod",
  jazzcash: "footer.payment.jazzcash",
  easypaisa: "footer.payment.easypaisa",
};
const socialLabelKeys = {
  facebook: "footer.social.facebook",
  instagram: "footer.social.instagram",
  tiktok: "footer.social.tiktok",
  youtube: "footer.social.youtube",
} as const satisfies Record<keyof PublicStoreConfig["social"], MessageKey>;

const linkClass = "inline-flex min-h-11 items-center text-sm text-muted-foreground transition-colors hover:text-foreground lg:min-h-8";

// FR-1.4: contact info, WhatsApp, social links and policy pages.
export function SiteFooter({ config }: { config: PublicStoreConfig }) {
  const { store, social } = config;
  const socials = (Object.keys(socialLabelKeys) as Array<keyof typeof socialLabelKeys>).filter((k) => social[k]);
  const year = new Date().getFullYear();

  return (
    <footer className="mt-auto border-t bg-muted/40">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-[1.4fr_1fr_1fr_1.2fr]">
        <section aria-label={t("footer.about", { name: store.name })} className="max-w-sm">
          <StoreLogo store={store} className="text-3xl" imgClassName="h-12 max-w-48" />
          <p className="mt-3 text-sm text-muted-foreground">{store.tagline}</p>
          <ul className="mt-6 flex flex-col gap-2.5 text-sm">
            <li className="flex gap-2.5">
              <Truck aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              {config.delivery.message}
            </li>
            <li className="flex gap-2.5">
              <PackageOpen aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              {config.openParcelText}
            </li>
            <li className="flex gap-2.5">
              <Banknote aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              {config.paymentMethods.map((m) => t(paymentLabelKeys[m])).join(", ")}
            </li>
          </ul>
        </section>

        <nav aria-labelledby="footer-help">
          <h2 id="footer-help" className="text-sm font-semibold">{t("footer.help")}</h2>
          <ul className="mt-3 flex flex-col">
            {helpLinks.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className={linkClass}>{t(link.labelKey)}</Link>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-labelledby="footer-company">
          <h2 id="footer-company" className="text-sm font-semibold">{store.name}</h2>
          <ul className="mt-3 flex flex-col">
            {companyLinks.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className={linkClass}>{t(link.labelKey)}</Link>
              </li>
            ))}
          </ul>
        </nav>

        <section aria-labelledby="footer-contact">
          <h2 id="footer-contact" className="text-sm font-semibold">{t("footer.getInTouch")}</h2>
          <ul className="mt-3 flex flex-col">
            {store.whatsappUrl ? (
              <li>
                <a href={store.whatsappUrl} target="_blank" rel="noopener" className={`${linkClass} gap-2.5`}>
                  <WhatsAppIcon className="size-4" />
                  {t("footer.whatsapp", { phone: store.whatsapp ? displayPhone(store.whatsapp) : "" }).trim()}
                </a>
              </li>
            ) : null}
            {store.phone ? (
              <li>
                <a href={telHref(store.phone)} className={`${linkClass} gap-2.5`}>
                  <Phone aria-hidden className="size-4" />
                  {displayPhone(store.phone)}
                </a>
              </li>
            ) : null}
            {store.email ? (
              <li>
                <a href={`mailto:${store.email}`} className={`${linkClass} gap-2.5 break-all`}>
                  <Mail aria-hidden className="size-4 shrink-0" />
                  {store.email}
                </a>
              </li>
            ) : null}
            {store.address ? (
              <li className="flex gap-2.5 py-2 text-sm text-muted-foreground">
                <MapPin aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span>{store.address}</span>
              </li>
            ) : null}
            {!store.whatsappUrl && !store.phone && !store.email ? (
              <li>
                <Link href="/contact" className={linkClass}>{t("footer.sendMessage")}</Link>
              </li>
            ) : null}
          </ul>
          {socials.length ? (
            <ul aria-label={t("footer.followUs")} className="mt-4 flex flex-wrap gap-x-5">
              {socials.map((key) => (
                <li key={key}>
                  <a href={social[key]!} target="_blank" rel="noopener" className={linkClass}>
                    {t(socialLabelKeys[key])}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      </div>
      <div className="border-t">
        <p className="mx-auto max-w-7xl px-4 py-5 text-xs text-muted-foreground sm:px-6">
          {t("footer.copyright", { year, name: store.name })}
        </p>
      </div>
    </footer>
  );
}

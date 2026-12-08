import Link from "next/link";
import ChevronDown from "lucide-react/icons/chevron-down";
import { t, type MessageKey } from "@/i18n";
import { displayPhone, telHref } from "@/shared/phone";
import type { PublicStoreConfig } from "@/shared/settings";
import type { StorefrontCategory } from "@/shared/storefront";
import { companyLinks, helpLinks, routes } from "./links";
import { MyOrdersLink } from "./my-orders-link";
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

const linkClass =
  "inline-flex min-h-11 items-center text-sm text-muted-foreground transition-colors hover:text-foreground lg:min-h-0";
const headingClass = "mb-4 text-sm font-semibold tracking-wider text-foreground uppercase";

function LinkList({ links }: { links: ReadonlyArray<{ href: string; label: string }> }) {
  return (
    <ul className="flex flex-col lg:gap-2.5">
      {links.map((link) => (
        <li key={link.href}>
          {link.href === routes.recentOrders ? (
            <MyOrdersLink className={linkClass}>{link.label}</MyOrdersLink>
          ) : (
            <Link href={link.href} className={linkClass}>
              {link.label}
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}

// Phone footer section: a white card that opens on tap.
function Fold({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-xl bg-surface-lowest px-4 py-1">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-md text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="pb-2">{children}</div>
    </details>
  );
}

// FR-1.4: contact info, WhatsApp, social links and policy pages.
export function SiteFooter({ config, categories = [] }: { config: PublicStoreConfig; categories?: StorefrontCategory[] }) {
  const { store, social } = config;
  const socials = (Object.keys(socialLabelKeys) as Array<keyof typeof socialLabelKeys>).filter((k) => social[k]);
  const year = new Date().getFullYear();

  const help = helpLinks
    .filter((link) => link.href !== routes.contact)
    .map((link) => ({ href: link.href, label: t(link.labelKey) }));
  const company = companyLinks.map((link) => ({ href: link.href, label: t(link.labelKey) }));
  const shop = [
    { href: routes.shop, label: t("footer.shopAll") },
    ...categories.slice(0, 4).map((category) => ({ href: `/${category.slug}`, label: category.name })),
    { href: routes.newArrivals, label: t("nav.newArrivals") },
    { href: routes.onSale, label: t("nav.onSale") },
  ];

  const authLinks = [
    { href: routes.page("privacy-policy"), label: t("nav.privacyPolicy") },
    { href: routes.page("terms-and-conditions"), label: t("nav.termsConditions") },
    { href: routes.faqs, label: t("nav.faqs") },
  ];

  const contact = (
    <ul className="flex flex-col lg:gap-2.5">
      {store.whatsappUrl ? (
        <li>
          <a href={store.whatsappUrl} target="_blank" rel="noopener" className={`${linkClass} gap-2`}>
            <WhatsAppIcon className="size-4 lg:hidden" />
            {t("footer.whatsapp", { phone: store.whatsapp ? displayPhone(store.whatsapp) : "" }).trim()}
          </a>
        </li>
      ) : null}
      {store.phone ? (
        <li>
          <a href={telHref(store.phone)} className={linkClass}>
            {displayPhone(store.phone)}
          </a>
        </li>
      ) : null}
      {store.email ? (
        <li>
          <a href={`mailto:${store.email}`} className={`${linkClass} break-all`}>
            {store.email}
          </a>
        </li>
      ) : null}
      <li>
        <Link href={routes.contact} className={linkClass}>
          {t("footer.contactUs")}
        </Link>
      </li>
      {store.address ? <li className="py-1 text-sm text-muted-foreground lg:py-0">{store.address}</li> : null}
      {socials.length ? (
        <li>
          <ul aria-label={t("footer.followUs")} className="flex flex-wrap gap-x-4">
            {socials.map((key) => (
              <li key={key}>
                <a href={social[key]!} target="_blank" rel="noopener" className={linkClass}>
                  {t(socialLabelKeys[key])}
                </a>
              </li>
            ))}
          </ul>
        </li>
      ) : null}
    </ul>
  );

  const pills = (
    <ul aria-label={t("footer.paymentMethods")} className="flex flex-wrap items-center justify-center gap-2">
      {config.paymentMethods.map((m) => (
        <li key={m} className="rounded-full bg-surface-lowest px-3 py-1.5 text-xs font-medium text-foreground md:bg-surface-high md:py-1">
          {t(paymentLabelKeys[m])}
        </li>
      ))}
    </ul>
  );

  return (
    <footer className="mt-auto bg-surface pt-8 pb-6 group-has-data-auth-page/store:py-4 md:pt-16 md:pb-10 md:group-has-data-auth-page/store:py-6">
      <div className="mx-auto hidden max-w-7xl flex-col items-center justify-between gap-2 px-4 text-xs text-muted-foreground group-has-data-auth-page/store:flex md:flex-row md:px-6 lg:px-12">
        <p className="text-center">{t("footer.copyright", { year, name: store.name })}</p>
        <ul className="flex flex-wrap justify-center gap-x-6">
          {authLinks.map((link) => (
            <li key={link.href}>
              <Link href={link.href} className="inline-flex min-h-11 items-center hover:text-foreground lg:min-h-0">
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <div className="mx-auto max-w-7xl px-4 group-has-data-auth-page/store:hidden md:px-6 lg:px-12">
        <div className="flex flex-col gap-1 md:hidden">
          <Fold title={t("footer.supportTitle")}>
            <p className="text-sm text-muted-foreground">{t("footer.supportText")}</p>
            {contact}
          </Fold>
          <Fold title={t("footer.deliveryTitle")}>
            <p className="text-sm text-muted-foreground">
              {config.delivery.message}. {config.openParcelText}
            </p>
            <LinkList links={help} />
          </Fold>
          <Fold title={t("footer.shopCategories")}>
            <LinkList links={shop} />
          </Fold>
          <Fold title={t("footer.about", { name: store.name })}>
            <p className="text-sm text-muted-foreground">{store.tagline}</p>
            <LinkList links={company} />
          </Fold>
        </div>

        <div className="hidden gap-10 pb-12 md:grid md:grid-cols-2 lg:grid-cols-4">
          <section aria-labelledby="footer-about">
            <h2 id="footer-about" className={headingClass}>
              {t("footer.about", { name: store.name })}
            </h2>
            <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">{store.tagline}</p>
            <div className="mt-3">
              <LinkList links={company} />
            </div>
          </section>
          <nav aria-labelledby="footer-help">
            <h2 id="footer-help" className={headingClass}>
              {t("footer.help")}
            </h2>
            <LinkList links={help} />
          </nav>
          <section aria-labelledby="footer-contact">
            <h2 id="footer-contact" className={headingClass}>
              {t("footer.getInTouch")}
            </h2>
            {contact}
          </section>
          <nav aria-labelledby="footer-shop">
            <h2 id="footer-shop" className={headingClass}>
              {t("footer.shopCategories")}
            </h2>
            <LinkList links={shop} />
          </nav>
        </div>

        <div className="mt-6 flex flex-col-reverse items-center gap-4 text-xs text-muted-foreground md:mt-0 md:flex-row md:justify-between md:pt-8">
          <p className="text-center">{t("footer.copyright", { year, name: store.name })}</p>
          {pills}
        </div>
      </div>
    </footer>
  );
}

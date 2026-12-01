import Link from "next/link";
import Banknote from "lucide-react/icons/banknote";
import Mail from "lucide-react/icons/mail";
import MapPin from "lucide-react/icons/map-pin";
import PackageOpen from "lucide-react/icons/package-open";
import Phone from "lucide-react/icons/phone";
import Truck from "lucide-react/icons/truck";
import { Wordmark } from "@/components/brand/logo";
import { displayPhone, telHref } from "@/shared/phone";
import type { PublicStoreConfig } from "@/shared/settings";
import { companyLinks, helpLinks } from "./links";
import { WhatsAppIcon } from "./whatsapp-icon";

const paymentLabels = { cod: "Cash on delivery", jazzcash: "JazzCash", easypaisa: "Easypaisa" } as const;
const socialLabels = { facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube" } as const;

const linkClass = "inline-flex min-h-11 items-center text-on-primary-muted no-underline hover:text-on-primary sm:min-h-9";

// FR-1.4: contact info, WhatsApp, social links and policy pages.
export function SiteFooter({ config }: { config: PublicStoreConfig }) {
  const { store, social } = config;
  const socials = (Object.keys(socialLabels) as Array<keyof typeof socialLabels>).filter((k) => social[k]);
  const year = new Date().getFullYear();

  return (
    <footer className="mt-auto bg-primary text-on-primary">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-[1.4fr_1fr_1fr_1.2fr]">
        <section aria-label={`About ${store.name}`} className="max-w-sm">
          <Wordmark name={store.name} inverse className="text-4xl" />
          <p className="mt-4 text-on-primary-muted">{store.tagline}</p>
          <ul className="mt-6 flex flex-col gap-2.5 text-[0.9375rem]">
            <li className="flex gap-2.5">
              <Truck aria-hidden className="mt-0.5 size-[1.125rem] shrink-0 text-on-primary-muted" />
              {config.delivery.message}
            </li>
            <li className="flex gap-2.5">
              <PackageOpen aria-hidden className="mt-0.5 size-[1.125rem] shrink-0 text-on-primary-muted" />
              {config.openParcelText}
            </li>
            <li className="flex gap-2.5">
              <Banknote aria-hidden className="mt-0.5 size-[1.125rem] shrink-0 text-on-primary-muted" />
              {config.paymentMethods.map((m) => paymentLabels[m]).join(", ")}
            </li>
          </ul>
        </section>

        <nav aria-labelledby="footer-help">
          <h2 id="footer-help" className="font-sans text-[0.9375rem] font-semibold">Help</h2>
          <ul className="mt-3 flex flex-col">
            {helpLinks.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className={linkClass}>{link.label}</Link>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-labelledby="footer-company">
          <h2 id="footer-company" className="font-sans text-[0.9375rem] font-semibold">{store.name}</h2>
          <ul className="mt-3 flex flex-col">
            {companyLinks.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className={linkClass}>{link.label}</Link>
              </li>
            ))}
          </ul>
        </nav>

        <section aria-labelledby="footer-contact">
          <h2 id="footer-contact" className="font-sans text-[0.9375rem] font-semibold">Get in touch</h2>
          <ul className="mt-3 flex flex-col">
            {store.whatsappUrl ? (
              <li>
                <a href={store.whatsappUrl} target="_blank" rel="noopener" className={`${linkClass} gap-2.5`}>
                  <WhatsAppIcon className="size-[1.125rem]" />
                  WhatsApp {store.whatsapp ? displayPhone(store.whatsapp) : ""}
                </a>
              </li>
            ) : null}
            {store.phone ? (
              <li>
                <a href={telHref(store.phone)} className={`${linkClass} gap-2.5`}>
                  <Phone aria-hidden className="size-[1.125rem]" />
                  {displayPhone(store.phone)}
                </a>
              </li>
            ) : null}
            {store.email ? (
              <li>
                <a href={`mailto:${store.email}`} className={`${linkClass} gap-2.5 break-all`}>
                  <Mail aria-hidden className="size-[1.125rem] shrink-0" />
                  {store.email}
                </a>
              </li>
            ) : null}
            {store.address ? (
              <li className="flex gap-2.5 py-2 text-on-primary-muted">
                <MapPin aria-hidden className="mt-0.5 size-[1.125rem] shrink-0" />
                <span>{store.address}</span>
              </li>
            ) : null}
            {!store.whatsappUrl && !store.phone && !store.email ? (
              <li>
                <Link href="/contact" className={linkClass}>Send us a message</Link>
              </li>
            ) : null}
          </ul>
          {socials.length ? (
            <ul aria-label="Follow us" className="mt-4 flex flex-wrap gap-x-5">
              {socials.map((key) => (
                <li key={key}>
                  <a href={social[key]!} target="_blank" rel="noopener" className={linkClass}>
                    {socialLabels[key]}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      </div>
      <div className="border-t border-white/15">
        <p className="mx-auto max-w-7xl px-4 py-5 text-sm text-on-primary-muted sm:px-6">
          © {year} {store.name}. Prices in Pakistani rupees (PKR).
        </p>
      </div>
    </footer>
  );
}

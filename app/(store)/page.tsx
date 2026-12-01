import Link from "next/link";
import ArrowDown from "lucide-react/icons/arrow-down";
import Banknote from "lucide-react/icons/banknote";
import MessageCircleMore from "lucide-react/icons/message-circle-more";
import PackageOpen from "lucide-react/icons/package-open";
import Truck from "lucide-react/icons/truck";
import { ZipVisual } from "@/components/store/home/zip-visual";
import { routes } from "@/components/store/links";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { buttonClass } from "@/components/ui/button";
import { t } from "@/i18n";
import { getDb } from "@/server/db/client";
import { getPublicStoreConfig } from "@/server/services/store-config";

// Launch home page (hero-centric, Swiss minimal). Phase 4 adds banners, categories and products.
export default function Home() {
  const config = getPublicStoreConfig(getDb());
  const whatsapp = config.store.whatsappUrl;

  const benefits = [
    { Icon: Truck, title: config.delivery.message, body: t("home.benefit.deliveryBody") },
    { Icon: PackageOpen, title: t("home.benefit.openTitle"), body: t("home.benefit.openBody") },
    { Icon: Banknote, title: t("home.benefit.codTitle"), body: t("home.benefit.codBody") },
    { Icon: MessageCircleMore, title: t("home.benefit.confirmTitle"), body: t("home.benefit.confirmBody") },
  ];

  const steps = [
    { title: t("home.step1.title"), body: t("home.step1.body") },
    { title: t("home.step2.title"), body: t("home.step2.body") },
    { title: t("home.step3.title"), body: t("home.step3.body") },
  ];

  const primaryAction = whatsapp ? (
    <a href={whatsapp} target="_blank" rel="noopener" className={buttonClass("inverse", "lg")}>
      <WhatsAppIcon className="size-5" />
      {t("home.cta.whatsapp")}
    </a>
  ) : (
    <Link href={routes.contact} className={buttonClass("inverse", "lg")}>
      {t("home.cta.contact")}
    </Link>
  );

  return (
    <>
      <section className="bg-primary text-on-primary">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16 lg:py-20">
          <div className="max-w-xl">
            <p className="text-sm font-medium text-on-primary-muted">{t("home.hero.kicker")}</p>
            <h1 className="mt-4 text-[2.75rem] leading-[1.05] sm:text-6xl lg:text-7xl">{t("home.hero.title")}</h1>
            <p className="mt-6 text-lg leading-8 text-on-primary-muted">{t("home.hero.body")}</p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
              {primaryAction}
              <a
                href="#how-it-works"
                className="inline-flex min-h-11 items-center justify-center gap-2 text-base font-medium text-on-primary underline decoration-on-primary-muted underline-offset-4 transition-colors duration-200 hover:decoration-on-primary"
              >
                {t("home.hero.secondaryCta")}
                <ArrowDown aria-hidden className="size-4" />
              </a>
            </div>
          </div>
          <ZipVisual className="aspect-[4/3] w-full rounded-2xl ring-1 ring-white/10 lg:aspect-[4/5]" />
        </div>
      </section>

      <section aria-labelledby="benefits-heading" className="border-b border-line">
        <h2 id="benefits-heading" className="sr-only">{t("home.benefits.heading")}</h2>
        <ul className="mx-auto grid max-w-7xl sm:grid-cols-2 lg:grid-cols-4">
          {benefits.map(({ Icon, title, body }, i) => (
            <li
              key={title}
              className={[
                "flex gap-4 px-4 py-8 sm:px-6",
                i > 0 ? "border-t border-line sm:border-t-0" : "",
                i % 2 === 1 ? "sm:border-s sm:border-line" : "",
                i >= 2 ? "sm:border-t sm:border-line lg:border-t-0" : "",
                i === 2 ? "lg:border-s lg:border-line" : "",
              ].join(" ")}
            >
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full border border-primary">
                <Icon aria-hidden className="size-5" />
              </span>
              <div>
                <p className="font-semibold text-ink">{title}</p>
                <p className="mt-1 text-[0.9375rem] leading-6 text-muted">{body}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section id="how-it-works" aria-labelledby="how-heading" className="mx-auto max-w-7xl scroll-mt-36 px-4 py-16 sm:px-6 lg:py-24">
        <div className="grid gap-10 lg:grid-cols-[0.8fr_2fr] lg:gap-16">
          <div>
            <h2 id="how-heading" className="text-4xl text-ink sm:text-5xl">{t("home.how.heading")}</h2>
            <p className="mt-4 text-lg text-muted">{t("home.how.body")}</p>
          </div>
          <ol className="grid gap-10 sm:grid-cols-3 sm:gap-8">
            {steps.map((step, i) => (
              <li key={step.title} className="border-t-2 border-primary pt-5">
                <span aria-hidden className="font-display text-5xl leading-none text-ink">{i + 1}</span>
                <h3 className="mt-5 font-sans text-lg font-semibold text-ink">
                  <span className="sr-only">Step {i + 1}: </span>
                  {step.title}
                </h3>
                <p className="mt-2 text-[0.9375rem] leading-6 text-muted">{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="px-4 pb-16 sm:px-6 lg:pb-24">
        <div className="mx-auto flex max-w-7xl flex-col items-start gap-8 rounded-2xl bg-primary px-6 py-12 text-on-primary sm:px-12 md:flex-row md:items-center md:justify-between">
          <div className="max-w-xl">
            <h2 className="text-3xl sm:text-4xl">{t("home.help.heading")}</h2>
            <p className="mt-3 text-on-primary-muted">{t("home.help.body")}</p>
          </div>
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            {primaryAction}
            <Link
              href={routes.faqs}
              className="inline-flex min-h-12 items-center justify-center rounded-(--radius-control) border border-on-primary-muted px-6 text-base font-medium text-on-primary no-underline transition-colors duration-200 hover:bg-white/10"
            >
              {t("home.help.faqs")}
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}

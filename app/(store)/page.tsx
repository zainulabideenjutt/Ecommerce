import Link from "next/link";
import ArrowDown from "lucide-react/icons/arrow-down";
import Banknote from "lucide-react/icons/banknote";
import MessageCircleMore from "lucide-react/icons/message-circle-more";
import PackageOpen from "lucide-react/icons/package-open";
import Truck from "lucide-react/icons/truck";
import { BannerSlider } from "@/components/store/home/banner-slider";
import { HomeSections } from "@/components/store/home/home-sections";
import { ZipVisual } from "@/components/store/home/zip-visual";
import { routes } from "@/components/store/links";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { t } from "@/i18n";
import { getDb } from "@/server/db/client";
import { getStorefrontHome } from "@/server/services/home";
import { getPublicStoreConfig } from "@/server/services/store-config";

// Home page (FR-1.1, FR-1.2): admin banners & configurable sections above Pakistan trust signals.
export default function Home() {
  const db = getDb();
  const config = getPublicStoreConfig(db);
  const home = getStorefrontHome(db);
  const whatsapp = config.store.whatsappUrl;

  const benefits = [
    { Icon: Truck, tint: "bg-brand-soft text-brand-soft-foreground", title: config.delivery.message, body: t("home.benefit.deliveryBody") },
    { Icon: PackageOpen, tint: "bg-info-soft text-info-soft-foreground", title: t("home.benefit.openTitle"), body: t("home.benefit.openBody") },
    { Icon: Banknote, tint: "bg-success-soft text-success-soft-foreground", title: t("home.benefit.codTitle"), body: t("home.benefit.codBody") },
    { Icon: MessageCircleMore, tint: "bg-highlight-soft text-highlight-soft-foreground", title: t("home.benefit.confirmTitle"), body: t("home.benefit.confirmBody") },
  ];

  const steps = [
    { title: t("home.step1.title"), body: t("home.step1.body") },
    { title: t("home.step2.title"), body: t("home.step2.body") },
    { title: t("home.step3.title"), body: t("home.step3.body") },
  ];

  const primaryAction = whatsapp ? (
    <Button size="lg" asChild>
      <a href={whatsapp} target="_blank" rel="noopener">
        <WhatsAppIcon className="size-4" />
        {t("home.cta.whatsapp")}
      </a>
    </Button>
  ) : (
    <Button size="lg" asChild>
      <Link href={routes.contact}>{t("home.cta.contact")}</Link>
    </Button>
  );

  return (
    <>
      {home.banners.length > 0 ? (
        <>
          <h1 className="sr-only">
            {config.store.name} — {t("store.tagline")}
          </h1>
          <BannerSlider banners={home.banners} />
        </>
      ) : (
        <section className="relative overflow-hidden border-b">
          <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(60rem_30rem_at_0%_0%,var(--brand-soft),transparent)]" />
          <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16 lg:py-24">
            <div className="max-w-xl">
              <Badge variant="brand" className="h-6 px-2.5">{t("home.hero.kicker")}</Badge>
              <h1 className="mt-5 text-4xl font-semibold tracking-tight text-balance sm:text-5xl lg:text-6xl">{t("home.hero.title")}</h1>
              <p className="mt-5 text-base leading-7 text-muted-foreground sm:text-lg">{t("home.hero.body")}</p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                {primaryAction}
                <Button size="lg" variant="outline" asChild>
                  <a href="#how-it-works">
                    {t("home.hero.secondaryCta")}
                    <ArrowDown aria-hidden />
                  </a>
                </Button>
              </div>
            </div>
            <ZipVisual className="aspect-[4/3] w-full rounded-2xl shadow-xl ring-1 ring-foreground/10 lg:aspect-[4/5]" />
          </div>
        </section>
      )}

      <HomeSections sections={home.sections} />

      <section aria-labelledby="benefits-heading" className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:py-16">
        <h2 id="benefits-heading" className="sr-only">{t("home.benefits.heading")}</h2>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {benefits.map(({ Icon, tint, title, body }) => (
            <li key={title}>
              <Card className="h-full">
                <CardContent className="flex flex-col gap-3">
                  <span className={`flex size-10 items-center justify-center rounded-lg ${tint}`}>
                    <Icon aria-hidden className="size-5" />
                  </span>
                  <div>
                    <p className="font-medium">{title}</p>
                    <p className="mt-1 text-sm leading-6 text-muted-foreground">{body}</p>
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      </section>

      <section id="how-it-works" aria-labelledby="how-heading" className="scroll-mt-36 border-y bg-muted/40">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[0.8fr_2fr] lg:gap-16 lg:py-20">
          <div>
            <h2 id="how-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">{t("home.how.heading")}</h2>
            <p className="mt-3 text-muted-foreground">{t("home.how.body")}</p>
          </div>
          <ol className="grid gap-4 sm:grid-cols-3">
            {steps.map((step, i) => (
              <li key={step.title}>
                <Card className="h-full">
                  <CardContent>
                    <span aria-hidden className="flex size-8 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                      {i + 1}
                    </span>
                    <h3 className="mt-4 font-semibold">
                      <span className="sr-only">Step {i + 1}: </span>
                      {step.title}
                    </h3>
                    <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{step.body}</p>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="px-4 py-14 sm:px-6 lg:py-20">
        <div className="mx-auto flex max-w-7xl flex-col items-start gap-6 rounded-2xl border bg-brand-soft px-6 py-10 sm:px-10 md:flex-row md:items-center md:justify-between">
          <div className="max-w-xl">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t("home.help.heading")}</h2>
            <p className="mt-2 text-muted-foreground">{t("home.help.body")}</p>
          </div>
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            {primaryAction}
            <Button size="lg" variant="outline" asChild className="bg-background">
              <Link href={routes.faqs}>{t("home.help.faqs")}</Link>
            </Button>
          </div>
        </div>
      </section>
    </>
  );
}

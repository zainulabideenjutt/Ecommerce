import type { Metadata } from "next";
import Link from "next/link";
import ArrowDown from "lucide-react/icons/arrow-down";
import ArrowRight from "lucide-react/icons/arrow-right";
import Banknote from "lucide-react/icons/banknote";
import MessageCircleMore from "lucide-react/icons/message-circle-more";
import PackageOpen from "lucide-react/icons/package-open";
import Truck from "lucide-react/icons/truck";
import { BannerSlider } from "@/components/store/home/banner-slider";
import { HomeSections } from "@/components/store/home/home-sections";
import { ZipVisual } from "@/components/store/home/zip-visual";
import { routes } from "@/components/store/links";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { t } from "@/i18n";
import { getDb } from "@/server/db/client";
import {
  getCachedPublicStoreConfig,
  getCachedStorefrontHome,
  getCachedStoreSettings,
} from "@/server/services/request-cache";
import { absoluteUrl, largestImage, shareMetadata } from "@/server/services/seo";

// NFR-10: rich brand + category title and description so Google recognises the brand and ranks the
// homepage first; the first banner is the share picture, else the logo.
export function generateMetadata(): Metadata {
  const db = getDb();
  const s = getCachedStoreSettings();
  const name = s["store.name"];
  const title = `${name} — ${t("home.seo.titleSuffix")}`;
  const description = s["store.tagline"]
    ? `${s["store.tagline"]} ${t("home.seo.defaultDescription", { name })}`
    : t("home.seo.defaultDescription", { name });
  const banner = getCachedStorefrontHome().banners.find((b) => b.image);
  return {
    title: { absolute: title },
    description,
    keywords: [
      name,
      `${name} Pakistan`,
      "kids toys Pakistan",
      "creative activity books for kids",
      "fun books for kids Pakistan",
      "acrylic LED board Pakistan",
      "kids essentials online Pakistan",
      "cash on delivery toys Pakistan",
    ],
    ...shareMetadata(db, { title, description, path: "/", image: largestImage(banner?.image), imageAlt: banner?.title }),
  };
}

// Home page (FR-1.1, FR-1.2): admin banners & configurable sections above Pakistan trust signals.
export default function Home() {
  const config = getCachedPublicStoreConfig();
  const home = getCachedStorefrontHome();
  const whatsapp = config.store.whatsappUrl;
  const heroBanner = home.banners[0] ?? null;
  const heroMobileImg = heroBanner ? (heroBanner.mobileImage ?? heroBanner.image) : null;
  const heroDesktopImg = heroBanner ? (heroBanner.image ?? heroBanner.mobileImage) : null;

  const benefits = [
    { Icon: Truck, title: config.delivery.message, body: t("home.benefit.deliveryBody") },
    ...(config.openParcelText
      ? [{ Icon: PackageOpen, title: t("home.benefit.openTitle"), body: t("home.benefit.openBody") }]
      : []),
    { Icon: Banknote, title: t("home.benefit.codTitle"), body: t("home.benefit.codBody") },
    { Icon: MessageCircleMore, title: t("home.benefit.confirmTitle"), body: t("home.benefit.confirmBody") },
  ];

  const homeUrl = absoluteUrl("/");
  const socialProfiles = Object.values(config.social).filter((url): url is string => Boolean(url));
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${homeUrl}#website`,
        name: config.store.name,
        alternateName: [`${config.store.name} Pakistan`, new URL(homeUrl).hostname],
        url: homeUrl,
        description: t("home.seo.defaultDescription", { name: config.store.name }),
        inLanguage: "en-PK",
        potentialAction: {
          "@type": "SearchAction",
          target: {
            "@type": "EntryPoint",
            urlTemplate: `${absoluteUrl("/search")}?q={search_term_string}`,
          },
          "query-input": "required name=search_term_string",
        },
      },
      {
        "@type": "Organization",
        "@id": `${homeUrl}#organization`,
        name: config.store.name,
        url: homeUrl,
        ...(config.store.logoUrl ? { logo: absoluteUrl(config.store.logoUrl) } : {}),
        ...(socialProfiles.length > 0 ? { sameAs: socialProfiles } : {}),
        ...(config.store.phone || config.store.email
          ? {
              contactPoint: {
                "@type": "ContactPoint",
                contactType: "customer service",
                areaServed: "PK",
                ...(config.store.phone ? { telephone: config.store.phone } : {}),
                ...(config.store.email ? { email: config.store.email } : {}),
              },
            }
          : {}),
      },
    ],
  };

  const steps = [
    { title: t("home.step1.title"), body: t("home.step1.body") },
    { title: t("home.step2.title"), body: t("home.step2.body") },
    { title: t("home.step3.title"), body: t("home.step3.body") },
  ];

  const primaryAction = (
    <Button variant="ghost" asChild className="bg-surface-lowest text-foreground shadow-card hover:bg-surface-high">
      {whatsapp ? (
        <a href={whatsapp} target="_blank" rel="noopener">
          <WhatsAppIcon className="size-4 text-brand" />
          {t("home.cta.whatsapp")}
        </a>
      ) : (
        <Link href={routes.contact}>{t("home.cta.contact")}</Link>
      )}
    </Button>
  );

  return (
    <>
      {heroMobileImg ? (
        <link
          rel="preload"
          as="image"
          href={heroMobileImg.src}
          imageSrcSet={heroMobileImg.srcSet}
          imageSizes="100vw"
          media="(max-width: 1023px)"
          fetchPriority="high"
        />
      ) : null}
      {heroDesktopImg ? (
        <link
          rel="preload"
          as="image"
          href={heroDesktopImg.src}
          imageSrcSet={heroDesktopImg.srcSet}
          imageSizes="(min-width: 1280px) 700px, 58vw"
          media="(min-width: 1024px)"
          fetchPriority="high"
        />
      ) : null}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c") }}
      />
      {home.banners.length > 0 ? (
        <>
          <h1 className="sr-only">
            {config.store.name} — {t("home.seo.titleSuffix")}
          </h1>
          <BannerSlider banners={home.banners} kicker={t("home.hero.kicker")} tagline={config.store.tagline} />
        </>
      ) : (
        // No banners yet: the same split hero with the drawn zip visual.
        <section className="mx-auto w-full max-w-7xl px-4 pt-4 lg:px-12 lg:pt-8">
          <div className="grid overflow-hidden rounded-xl bg-surface shadow-card lg:grid-cols-12">
            <div className="flex flex-col justify-center gap-5 p-6 sm:p-10 lg:col-span-5 lg:gap-6 lg:p-14">
              <p className="text-xs font-semibold tracking-[0.2em] text-brand uppercase">{t("home.hero.kicker")}</p>
              <h1 className="text-3xl font-semibold tracking-tight text-balance lg:text-5xl lg:leading-[1.08]">
                {t("home.hero.title")}
              </h1>
              <p className="max-w-md text-base leading-relaxed text-muted-foreground">{t("home.hero.body")}</p>
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center lg:pt-2">
                <Button asChild className="h-12 bg-inverse px-7 text-inverse-foreground hover:bg-inverse/90 lg:h-12">
                  <Link href={routes.shop}>
                    {t("home.hero.shopCta")}
                    <ArrowRight aria-hidden />
                  </Link>
                </Button>
                <Button variant="outline" asChild className="h-12 lg:h-12">
                  <a href="#how-it-works">
                    {t("home.hero.secondaryCta")}
                    <ArrowDown aria-hidden />
                  </a>
                </Button>
              </div>
            </div>
            <div className="lg:col-span-7">
              <ZipVisual className="aspect-[4/5] w-full sm:aspect-[4/3] lg:h-full lg:min-h-[540px]" />
            </div>
          </div>
        </section>
      )}

      <section aria-labelledby="benefits-heading" className="py-6 lg:my-16 lg:bg-surface lg:py-12">
        <div className="mx-auto max-w-7xl px-4 lg:px-12">
          <h2
            id="benefits-heading"
            className="sr-only text-xs font-semibold tracking-[0.18em] text-muted-foreground uppercase lg:not-sr-only lg:mb-8"
          >
            {t("home.benefits.heading")}
          </h2>
          <ul className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-8">
            {benefits.map(({ Icon, title, body }) => (
              <li key={title} className="flex items-center gap-3 rounded-xl bg-surface p-3.5 lg:items-start lg:gap-4 lg:bg-transparent lg:p-0">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-container/60 text-brand-container-foreground lg:size-10 lg:rounded-lg lg:bg-surface-lowest lg:text-brand lg:shadow-card">
                  <Icon aria-hidden className="size-[1.125rem] lg:size-5" strokeWidth={1.75} />
                </span>
                <div className="min-w-0">
                  <p className="text-xs leading-snug font-medium text-foreground lg:mb-1 lg:text-sm lg:font-semibold">{title}</p>
                  <p className="hidden text-xs leading-relaxed text-muted-foreground lg:block">{body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <HomeSections
        sections={home.sections}
        whatsappUrl={whatsapp}
        whatsappProductMessage={config.store.whatsappProductMessage}
        prioritizeFirstSection={home.banners.length === 0}
      />

      <section
        id="how-it-works"
        aria-labelledby="how-heading"
        className="mx-auto w-full max-w-7xl scroll-mt-[calc(var(--store-header-h,9rem)+1rem)] px-4 pb-8 lg:px-12 lg:pb-16"
      >
        <div className="rounded-xl bg-surface p-5 sm:p-10 lg:p-12">
          <div className="mb-6 max-w-2xl lg:mb-10">
            <p className="mb-2 font-mono text-xs tracking-widest text-brand uppercase">{t("home.how.kicker")}</p>
            <h2 id="how-heading" className="text-2xl font-semibold tracking-tight lg:text-3xl">
              {t("home.how.heading")}
            </h2>
          </div>
          <ol className="mb-6 grid gap-3 md:grid-cols-3 md:gap-6 lg:mb-10 lg:gap-10">
            {steps.map((step, i) => (
              <li key={step.title}>
                <Card className="h-full">
                  <CardContent>
                    <span
                      aria-hidden
                      className="mb-4 flex size-8 items-center justify-center rounded-full bg-brand-container text-xs font-bold text-brand-container-foreground tabular-nums"
                    >
                      {i + 1}
                    </span>
                    <h3 className="mb-1.5 text-base font-semibold">
                      <span className="sr-only">{t("home.stepPrefix", { step: i + 1 })}</span>
                      {step.title}
                    </h3>
                    <p className="text-sm leading-relaxed text-muted-foreground">{step.body}</p>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ol>
          <div className="flex flex-col justify-between gap-6 rounded-xl bg-surface-mid p-5 sm:p-8 md:flex-row md:items-center">
            <div className="space-y-1">
              <h3 className="text-lg font-semibold">{t("home.help.heading")}</h3>
              <p className="text-sm text-muted-foreground">{t("home.help.body")}</p>
            </div>
            <div className="flex shrink-0 flex-col gap-3 sm:flex-row sm:flex-wrap">
              {primaryAction}
              <Button variant="ghost" asChild className="bg-surface-lowest text-muted-foreground shadow-card hover:bg-surface-high">
                <Link href={routes.faqs}>{t("home.help.faqs")}</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="about-store-heading" className="mx-auto w-full max-w-7xl px-4 pb-10 lg:px-12 lg:pb-16">
        <div className="rounded-xl border border-border/60 bg-card/60 p-5 sm:p-8">
          <p className="mb-1.5 font-mono text-xs tracking-widest text-brand uppercase">
            {t("home.seo.kicker", { name: config.store.name })}
          </p>
          <h2 id="about-store-heading" className="mb-3 text-lg font-semibold tracking-tight text-foreground sm:text-xl">
            {t("home.seo.heading")}
          </h2>
          <div className="grid gap-3 text-sm leading-relaxed text-muted-foreground md:grid-cols-2 md:gap-6">
            <p>{t("home.seo.body1", { name: config.store.name })}</p>
            <p>{t("home.seo.body2", { name: config.store.name })}</p>
          </div>
        </div>
      </section>
    </>
  );
}

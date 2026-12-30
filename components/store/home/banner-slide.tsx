import Link from "next/link";
import ArrowRight from "lucide-react/icons/arrow-right";
import { routes } from "@/components/store/links";
import { buttonVariants } from "@/components/ui/button";
import { t } from "@/i18n/store";
import { cn } from "@/lib/utils";
import type { StorefrontBanner } from "@/shared/storefront";

export interface HeroCopy {
  kicker: string;
  tagline: string;
}

// One link wrapper for internal and external banner targets.
export function BannerLink({
  href,
  label,
  active,
  className,
  children,
}: {
  href: string;
  label?: string;
  active: boolean;
  className: string;
  children: React.ReactNode;
}) {
  const props = { "aria-label": label, tabIndex: active ? undefined : -1, className };
  return href.startsWith("/") ? (
    <Link href={href} prefetch={false} {...props}>
      {children}
    </Link>
  ) : (
    <a href={href} target="_blank" rel="noopener noreferrer" {...props}>
      {children}
    </a>
  );
}

// Phones: full-bleed photo with the words over it. Desktop: words on the left, photo on the right.
export function BannerSlideContent({
  banner,
  priority,
  active,
  copy,
}: {
  banner: StorefrontBanner;
  priority: boolean;
  active: boolean;
  copy: HeroCopy;
}) {
  const desktopImg = banner.image ?? banner.mobileImage;
  const mobileImg = banner.mobileImage ?? banner.image;
  const href = banner.linkUrl || routes.shop;
  const fallbackImg = mobileImg ?? desktopImg;
  const image = fallbackImg ? (
    <picture className="block h-full w-full">
      {desktopImg ? (
        <source
          media="(min-width: 1024px)"
          srcSet={desktopImg.srcSet}
          sizes="(min-width: 1280px) 700px, 58vw"
          width={1920}
          height={720}
        />
      ) : null}
      <img
        src={fallbackImg.src}
        srcSet={fallbackImg.srcSet}
        sizes="100vw"
        alt={banner.title}
        width={768}
        height={960}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : undefined}
        decoding="async"
        className="block h-full w-full object-cover"
      />
    </picture>
  ) : null;

  return (
    <div className="relative grid h-full lg:grid-cols-12">
      <div className="relative aspect-square max-h-[560px] w-full overflow-hidden bg-surface-mid sm:aspect-[16/10] lg:order-2 lg:col-span-7 lg:aspect-auto lg:h-full lg:max-h-none lg:min-h-[540px]">
        <div className="absolute inset-0">
          {banner.linkUrl ? (
            <BannerLink
              href={banner.linkUrl}
              label={banner.title}
              active={active}
              className="block h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              {image}
            </BannerLink>
          ) : (
            image
          )}
        </div>
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent lg:hidden" />
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-3 p-5 text-white lg:pointer-events-auto lg:static lg:order-1 lg:col-span-5 lg:justify-center lg:gap-6 lg:p-14 lg:pb-24 lg:text-foreground">
        <p className="hidden text-xs font-semibold tracking-[0.2em] text-brand uppercase lg:block">{copy.kicker}</p>
        <p className="text-[1.75rem] leading-[1.12] font-semibold tracking-tight text-balance lg:text-5xl lg:leading-[1.08]">
          {banner.title}
        </p>
        <p className="max-w-[30ch] text-sm leading-relaxed text-white/85 lg:max-w-md lg:text-base lg:text-muted-foreground">
          {copy.tagline}
        </p>
        <div className="pointer-events-auto lg:pt-2">
          <BannerLink
            href={href}
            active={active}
            className={cn(
              buttonVariants(),
              "h-12 w-full bg-white text-black shadow-md hover:bg-white/90 lg:h-12 lg:w-auto lg:bg-inverse lg:px-7 lg:text-inverse-foreground lg:shadow-none lg:hover:bg-inverse/90",
            )}
          >
            {t("home.hero.shopCta")}
            <ArrowRight aria-hidden />
          </BannerLink>
        </div>
      </div>
    </div>
  );
}

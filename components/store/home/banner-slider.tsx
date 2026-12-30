import { t } from "@/i18n/store";
import type { StorefrontBanner } from "@/shared/storefront";
import { BannerCarousel } from "./banner-carousel";
import { BannerSlideContent, type HeroCopy } from "./banner-slide";

// Renders a zero-JS Server Component when there is a single hero banner,
// and only ships the client carousel bundle when multiple banners are active.
export function BannerSlider({
  banners,
  kicker,
  tagline,
}: {
  banners: StorefrontBanner[];
} & HeroCopy) {
  if (banners.length === 0) return null;

  if (banners.length === 1) {
    const banner = banners[0]!;
    return (
      <div className="mx-auto w-full max-w-7xl lg:px-12 lg:pt-8">
        <section
          aria-label={t("home.slider.label")}
          className="relative overflow-hidden bg-surface lg:rounded-xl lg:shadow-card"
        >
          <BannerSlideContent banner={banner} priority active copy={{ kicker, tagline }} />
        </section>
      </div>
    );
  }

  return <BannerCarousel banners={banners} kicker={kicker} tagline={tagline} />;
}

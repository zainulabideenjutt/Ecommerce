import type { MessageKey } from "@/i18n";

// Storefront routes used by the shell. Pages are built in later phases (see docs/PHASES.md).
export const routes = {
  home: "/",
  shop: "/shop",
  wishlist: "/account/wishlist",
  newArrivals: "/shop?sort=newest",
  onSale: "/shop?onSale=1",
  search: "/search",
  cart: "/cart",
  account: "/account",
  trackOrder: "/orders/track",
  recentOrders: "/orders/recent",
  checkout: "/checkout",
  contact: "/contact",
  faqs: "/faqs",
  page: (slug: string) => `/pages/${slug}`,
} as const;

export const helpLinks: ReadonlyArray<{ href: string; labelKey: MessageKey }> = [
  { href: routes.recentOrders, labelKey: "orders.ui.navMyOrders" },
  { href: routes.trackOrder, labelKey: "nav.trackYourOrder" },
  { href: routes.page("shipping-policy"), labelKey: "nav.shippingPolicy" },
  { href: routes.page("return-exchange-policy"), labelKey: "nav.returnsExchanges" },
  { href: routes.faqs, labelKey: "nav.faqs" },
  { href: routes.contact, labelKey: "nav.contactUs" },
];

export const companyLinks: ReadonlyArray<{ href: string; labelKey: MessageKey }> = [
  { href: routes.page("about-us"), labelKey: "nav.aboutUs" },
  { href: routes.page("privacy-policy"), labelKey: "nav.privacyPolicy" },
  { href: routes.page("terms-and-conditions"), labelKey: "nav.termsConditions" },
];

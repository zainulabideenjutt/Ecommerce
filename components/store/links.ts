import type { StoreMessageKey } from "@/i18n/store";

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
  /** Guest orders saved on this device. Signed-in customers use `accountOrders` (see MyOrdersLink). */
  recentOrders: "/orders/recent",
  accountOrders: "/account/orders",
  checkout: "/checkout",
  contact: "/contact",
  faqs: "/faqs",
  page: (slug: string) => `/pages/${slug}`,
} as const;

export const helpLinks: ReadonlyArray<{ href: string; labelKey: StoreMessageKey }> = [
  { href: routes.recentOrders, labelKey: "orders.ui.navMyOrders" },
  { href: routes.trackOrder, labelKey: "nav.trackYourOrder" },
  { href: routes.page("shipping-policy"), labelKey: "nav.shippingPolicy" },
  { href: routes.page("return-exchange-policy"), labelKey: "nav.returnsExchanges" },
  { href: routes.faqs, labelKey: "nav.faqs" },
  { href: routes.contact, labelKey: "nav.contactUs" },
];

export const companyLinks: ReadonlyArray<{ href: string; labelKey: StoreMessageKey }> = [
  { href: routes.page("about-us"), labelKey: "nav.aboutUs" },
  { href: routes.page("privacy-policy"), labelKey: "nav.privacyPolicy" },
  { href: routes.page("terms-and-conditions"), labelKey: "nav.termsConditions" },
];

// Storefront routes used by the shell. Pages are built in later phases (see docs/PHASES.md).
export const routes = {
  home: "/",
  search: "/search",
  cart: "/cart",
  account: "/account",
  trackOrder: "/orders/track",
  contact: "/contact",
  faqs: "/faqs",
  page: (slug: string) => `/pages/${slug}`,
} as const;

export const helpLinks = [
  { href: routes.trackOrder, label: "Track your order" },
  { href: routes.page("shipping-policy"), label: "Shipping policy" },
  { href: routes.page("return-exchange-policy"), label: "Returns and exchanges" },
  { href: routes.faqs, label: "FAQs" },
  { href: routes.contact, label: "Contact us" },
] as const;

export const companyLinks = [
  { href: routes.page("about-us"), label: "About us" },
  { href: routes.page("privacy-policy"), label: "Privacy policy" },
  { href: routes.page("terms-and-conditions"), label: "Terms and conditions" },
] as const;

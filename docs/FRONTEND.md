# Frontend rules

Read this before any UI work. CLAUDE.md has the short version.

## Skills
Order when they disagree: CLAUDE.md → frontend-design → ui-styling → design.
- **frontend-design**: visual direction. The Zain Wear look is fixed; extend it.
- **ui-styling**: shadcn/ui + Tailwind (read https://ui.shadcn.com/llms.txt or the component's page before using a new component).
- **design**: brand assets (logo, banners, social images) only when asked. Not for screens.

## Stitch first
Applies to every new page and every new UI design, storefront and admin.
1. Design the screen in Google Stitch (project `9356046455889364598`) with the existing design system.
2. Only then start coding, following that screen with shadcn/ui and the tokens in `app/globals.css`.
3. Add the finished page to the website.

If Stitch fails or times out, tell the user; don't design the screen by hand instead.

## Layout (NFR-1)
- Mobile-first. Every page works at 375, 768 and 1280: no horizontal scroll, 44×44px touch targets (below `lg`, compact icon buttons, card Wishlist/Quick View/`+` triggers, size pills, and interactive colour swatches must sit inside at least a 44×44px / `min-h-11 min-w-11` hit area, e.g. a 36px visual circle inside a 44×44px button).
- Grid: 2 columns < 640px, 3 at 640–1024px, 4 above. Mobile: hamburger menu, sticky add-to-cart bar, bottom-sheet filters. Tablet: collapsible filter sidebar. Desktop: always-visible sidebar, mega menu.
- Never put `hidden` and a display class on the same element at the same breakpoint (`hidden lg:flex` is fine).
- Admin tables (`DataTable`) show from `lg`; below that the same data renders as cards. When a list renders twice, give each copy its own element ids.

## Components
- Every screen is built from shadcn/ui in `components/ui` (`npx shadcn@latest add <name>`), composed in `components/admin`, `components/store` or the page. No second component library.
- After `shadcn add`: switch icons to per-file lucide imports, and keep phone sizes: Button, Input, InputGroup, Select, Toggle, Sidebar menu, Command and DropdownMenu items are **44px below `lg`**; Switch and Checkbox keep their look but get a 44px invisible hit area (`after:` inset) below `lg`, compact shadcn sizes from `lg` up.
- `Select` opens under its trigger (`position="popper"` default in `components/ui/select.tsx`).
- shadcn `Button` has no default `type`: every non-submit button inside a `<form>` needs `type="button"` (Radix triggers already set it).
- Admin layout: shadcn `Sidebar` (`components/admin/app-sidebar.tsx`). Forms: shadcn `Field` + TanStack Form via `FormField`, `OptionSelect`, `SwitchField`, `ChoiceChips` (`components/admin/fields.tsx`).
- **No form modals or side-drawer forms.** All admin add/edit flows (products, categories, brands, attributes, coupons, team) use dedicated pages (`/new`, `/[id]`) with a clear `BackBar` (`← Back to …`) and matching `loading.tsx` skeletons; small quick controls use inline inputs (quick attribute value add) or a `Popover` (stock adjust). Side sheets (`FormSheet`) are only for read-only panels like stock history. Centred dialogs in admin are only for destructive confirmations (`ConfirmDialog`); on the storefront, a lean Quick View dialog (`ProductQuickView`) is allowed from a product card's Quick View trigger.
- Server components can render shadcn components but must not pass functions to them.
- Icons: `import Menu from "lucide-react/icons/menu"`, never `from "lucide-react"` (lint blocks it; vinext can't optimize the barrel). `lucide-react` stays in `optimizeDeps.exclude`.
- Ratings: `StarRating` (`components/star-rating.tsx`) for read-only stars in the store and admin.
- `/dev/ui` previews shared parts (404 in production). Add new shared parts to it.

## Brand and colour
- Wordmark `components/brand/logo.tsx` (Marcellus via `font-brand`; `inverse` = white, only on the dark zip artwork). Text font Geist. Both self-hosted via Fontsource.
- Light + dark themes via next-themes (`components/theme-provider.tsx`; `ThemeToggle` in the store header/menu, admin header, login). Default follows the device.
- All tokens live once in `app/globals.css` (`:root` and `.dark`). Every text pair ≥ 4.5:1; re-check contrast when changing a value. Field outlines follow Stitch (filled in light, hairline in dark) and are below 3:1.
- Dark mode is Stitch's "Obsidian Editorial" design system (`assets/23f347e864ea4a49b3bdf169d2f6ce77`): near-black layers, 1px hairlines (via `shadow-card`), shadows only on overlays. Don't derive dark colours from the light ones.
- Look: the Google Stitch screens (project `9356046455889364598`). Warm off-white canvas, white cards, ink buttons (softer ink `--primary-soft` in the admin), one teal `brand`, `brand-container` for active/positive states, amber `highlight`; meaning colours `destructive`/`sale`, `success`, `warning`, `info`, each with `-soft` / `-soft-foreground`. Don't add hues. Never hard-code colours in components.
- No outlines for structure: cards are `bg-card shadow-card`, panels and rows use the tonal steps (`bg-surface`, `surface-mid`, `surface-high`), inputs are filled (`bg-field`).
- Actions drawn in Stitch but not built yet are shown disabled with a "Soon" badge (`t("common.soon")`).

## Storefront patterns (UX spec v2, 2026-12-03; research: Baymard + Shopify Horizon/Dawn)
- Product card & Quick View (3-tier purchase workflow): whole card is one link; desktop hover swaps to the second photo and shows an inline quick-add size row; touch shows a `+` button (`44×44px` hit area) for the same inline row. Inline quick-add is never a modal. Separately, a top-right Quick View icon trigger (`44×44px` hit area below `lg`) may open a lean `ProductQuickView` Dialog (`max-w-3xl`: 4:5 gallery, title/SKU/PKR price, swatches/sizes, stock status, quantity stepper, Add to Bag + Wishlist heart, COD/open-parcel note, and `"View full product details →"` link; no long description or review bloat).
- Product page is always its own page. Desktop hover zoom follows the cursor, click opens the lightbox (pinch on touch). Sizes are buttons. Mobile sticky add-to-cart bar.
- Add to cart opens the slide-out bag drawer (`client/cart-drawer.ts`, a Sheet; it is a mini-cart, not a form). `/cart` stays the full bag page.
- Phone/tablet app shell (below `lg`): the tab bar (`BottomNav`: Home, Shop, Wishlist, Bag, Account) shows on every store page, sign-in and account pages included; only the product page swaps it for its buy bar, and checkout has its own focused layout without it. Sub-pages keep their tab lit (`bottom-nav-tabs.ts`). The Bag tab opens the bag drawer above the tab bar (the bar stays tappable; another tab closes the bag and opens that tab). Sign-in pages use the normal header and footer at every size.
- Floating WhatsApp button (`WhatsAppButton`) bottom right on every store page when a WhatsApp number is set: opens `wa.me/<number>?text=Hi`. Fixed bottom elements read `--tab-bar-height` / `--bottom-bar-height` from `globals.css` to sit above the bars (bag drawer, WhatsApp button, toasts).
- Checkout: own page, guest by default, one page with numbered sections, summary always visible.
- Motion: transform/opacity only, 150–300 ms, off under `prefers-reduced-motion`.

## Content and performance
- Catalog pages are server components (SEO, NFR-10); client components only where interactive.
- All user-facing strings through `t()` from `@/i18n`.
- Images: `<img>` with WebP `srcset` from the upload pipeline, `loading="lazy"` below the fold, explicit width/height (NFR-4).
- Budget: < 3 s on 4G, Lighthouse mobile ≥ 80 (NFR-3).

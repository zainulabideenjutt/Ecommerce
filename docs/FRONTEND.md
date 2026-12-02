# Frontend rules

Read this before any UI work. CLAUDE.md has the short version.

## Skills
Order when they disagree: CLAUDE.md → frontend-design → ui-styling → design.
- **frontend-design**: visual direction. The Zain Wear look is fixed; extend it.
- **ui-styling**: shadcn/ui + Tailwind (read https://ui.shadcn.com/llms.txt or the component's page before using a new component).
- **design**: brand assets (logo, banners, social images) only when asked. Not for screens.

## Layout (NFR-1)
- Mobile-first. Every page works at 375, 768 and 1280: no horizontal scroll, 44×44px touch targets.
- Grid: 2 columns < 640px, 3 at 640–1024px, 4 above. Mobile: hamburger menu, sticky add-to-cart bar, bottom-sheet filters. Tablet: collapsible filter sidebar. Desktop: always-visible sidebar, mega menu.
- Never put `hidden` and a display class on the same element at the same breakpoint (`hidden lg:flex` is fine).
- Admin tables (`DataTable`) show from `lg`; below that the same data renders as cards. When a list renders twice, give each copy its own element ids.

## Components
- Every screen is built from shadcn/ui in `components/ui` (`npx shadcn@latest add <name>`), composed in `components/admin`, `components/store` or the page. No second component library.
- After `shadcn add`: switch icons to per-file lucide imports, and keep phone sizes: Button, Input, InputGroup, Select, Toggle, Sidebar menu, Command and DropdownMenu items are **44px below `lg`**, compact shadcn sizes from `lg` up.
- `Select` opens under its trigger (`position="popper"` default in `components/ui/select.tsx`).
- shadcn `Button` has no default `type`: every non-submit button inside a `<form>` needs `type="button"` (Radix triggers already set it).
- Admin layout: shadcn `Sidebar` (`components/admin/app-sidebar.tsx`). Forms: shadcn `Field` + TanStack Form via `FormField`, `OptionSelect`, `SwitchField`, `ChoiceChips` (`components/admin/fields.tsx`).
- **No form modals or side-drawer forms.** All admin add/edit flows (products, categories, brands, attributes, team) use dedicated pages (`/new`, `/[id]`) with a clear `BackBar` (`← Back to …`) and matching `loading.tsx` skeletons; small quick controls use inline inputs (quick attribute value add) or a `Popover` (stock adjust). Side sheets (`FormSheet`) are only for read-only panels like stock history. Centred dialogs only for destructive confirmations (`ConfirmDialog`).
- Server components can render shadcn components but must not pass functions to them.
- Icons: `import Menu from "lucide-react/icons/menu"`, never `from "lucide-react"` (lint blocks it; vinext can't optimize the barrel). `lucide-react` stays in `optimizeDeps.exclude`.
- `/dev/ui` previews shared parts (404 in production). Add new shared parts to it.

## Brand and colour
- Wordmark `components/brand/logo.tsx` (Marcellus via `font-brand`; `inverse` = white, only on the dark zip artwork). Text font Geist. Both self-hosted via Fontsource.
- Light + dark themes via next-themes (`components/theme-provider.tsx`; `ThemeToggle` in the store header/menu, admin header, login). Default follows the device.
- All tokens live once in `app/globals.css` (`:root` and `.dark`). Every text pair ≥ 4.5:1, field borders ≥ 3:1 in both themes; re-check contrast when changing a value.
- Palette (60-30-10): zinc neutrals; teal `primary` (the one brand colour); amber `highlight`; meaning colours `destructive`/`sale` (red), `success` (green), `warning` (amber), `info` (sky), each with `-soft` / `-soft-foreground` (`<Badge variant="success|warning|info|highlight|brand|sale|destructive">`). Don't add hues. No decorative strips. Never hard-code colours in components.

## Content and performance
- Catalog pages are server components (SEO, NFR-10); client components only where interactive.
- All user-facing strings through `t()` from `@/i18n`.
- Images: `<img>` with WebP `srcset` from the upload pipeline, `loading="lazy"` below the fold, explicit width/height (NFR-4).
- Budget: < 3 s on 4G, Lighthouse mobile ≥ 80 (NFR-3).

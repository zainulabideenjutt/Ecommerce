import { redirect } from "next/navigation";

// FR-A5.2: banners are managed in the "Banner slider" card on Home sections.
// Add/edit stay on /admin/banners/new and /admin/banners/[id].
export default function BannersPage() {
  redirect("/admin/home-sections");
}

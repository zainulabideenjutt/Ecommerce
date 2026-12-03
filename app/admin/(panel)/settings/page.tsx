import { redirect } from "next/navigation";

// /admin/settings has no page of its own yet; start at store settings.
export default function SettingsIndex() {
  redirect("/admin/settings/store");
}

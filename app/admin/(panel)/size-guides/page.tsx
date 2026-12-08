import { redirect } from "next/navigation";

// FR-A2.7: size guides are a tab of Sizes & colours. Add/edit keep
// /admin/size-guides/new and /admin/size-guides/[id].
export default function SizeGuidesPage() {
  redirect("/admin/attributes?tab=size-guides");
}

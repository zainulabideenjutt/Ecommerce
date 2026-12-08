import { redirect } from "next/navigation";

// FR-A2.6: values are edited in place on their option type's page (Popover quick edit).
export default async function AttributeValuePage({ params }: { params: Promise<{ id: string; valueId: string }> }) {
  const { id } = await params;
  redirect(`/admin/attributes/${encodeURIComponent(id)}`);
}

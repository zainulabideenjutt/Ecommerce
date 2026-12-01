import { notFound } from "next/navigation";
import { UiPreview } from "./preview";

// Component preview for development and the agent-browser checks. Never served in production.
export const dynamic = "force-dynamic";

export default function DevUiPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <UiPreview />;
}

import Link from "next/link";
import ChevronLeft from "lucide-react/icons/chevron-left";
import ChevronRight from "lucide-react/icons/chevron-right";
import { Button } from "@/components/ui/button";

// Previous / next links under a list.
export function Pager({
  label,
  page,
  pages,
  prev,
  next,
  prevLabel = "Previous",
  nextLabel = "Next",
}: {
  label: string;
  page: number;
  pages: number;
  prev?: string;
  next?: string;
  prevLabel?: string;
  nextLabel?: string;
}) {
  if (pages <= 1) return null;
  return (
    <nav aria-label={label} className="mt-4 flex items-center justify-between gap-2 rounded-xl bg-surface p-3">
      {prev ? (
        <Button variant="ghost" asChild className="bg-surface-lowest shadow-card">
          <Link href={prev}>
            <ChevronLeft />
            {prevLabel}
          </Link>
        </Button>
      ) : (
        <span />
      )}
      <span className="text-sm text-muted-foreground">
        Page {page} of {pages}
      </span>
      {next ? (
        <Button variant="ghost" asChild className="bg-surface-lowest shadow-card">
          <Link href={next}>
            {nextLabel}
            <ChevronRight />
          </Link>
        </Button>
      ) : (
        <span />
      )}
    </nav>
  );
}

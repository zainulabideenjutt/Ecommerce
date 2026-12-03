import { cn } from "@/lib/utils";

// Readable typography for admin-written page HTML. The HTML is sanitized on save and on
// output by the server (NFR-7); this only styles it, with theme tokens.
export function RichHtml({ html, className, testId }: { html: string; className?: string; testId?: string }) {
  return (
    <div
      data-testid={testId}
      className={cn(
        "max-w-prose text-base/relaxed text-muted-foreground",
        "[&>*+*]:mt-4 [&_a]:font-medium [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-4",
        "[&_h2]:pt-4 [&_h2]:font-heading [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:tracking-tight [&_h2]:text-foreground",
        "[&_h3]:pt-3 [&_h3]:font-heading [&_h3]:text-lg [&_h3]:font-semibold [&_h3]:text-foreground",
        "[&_li]:mt-1.5 [&_ol]:list-decimal [&_ol]:ps-6 [&_ul]:list-disc [&_ul]:ps-6 [&_li]:ps-1",
        "[&_b]:font-semibold [&_b]:text-foreground [&_strong]:font-semibold [&_strong]:text-foreground",
        "[&_blockquote]:border-s-2 [&_blockquote]:ps-4 [&_blockquote]:italic",
        className,
      )}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

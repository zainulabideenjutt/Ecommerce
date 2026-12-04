"use client";

import Bold from "lucide-react/icons/bold";
import Heading2 from "lucide-react/icons/heading-2";
import Italic from "lucide-react/icons/italic";
import List from "lucide-react/icons/list";
import ListOrdered from "lucide-react/icons/list-ordered";
import { useEffect, useRef, type ComponentType } from "react";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";

type Command = { label: string; icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>; run: () => void };

// Simple formatting for product descriptions (bold, italic, heading, lists). The server
// cleans the HTML on save (NFR-7), so anything pasted that isn't allowed is dropped there.
export function RichTextEditor({
  id,
  label,
  value,
  onChange,
  describedBy,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (html: string) => void;
  describedBy?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (ref.current && ref.current.innerHTML !== value) ref.current.innerHTML = value;
    // Only on mount: afterwards the element owns its HTML.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // execCommand is deprecated but still the only built-in way to format a contenteditable.
  const exec = (command: string, arg?: string) => {
    ref.current?.focus();
    document.execCommand(command, false, arg);
    onChange(ref.current?.innerHTML ?? "");
  };
  const commands: Command[] = [
    { label: "Bold", icon: Bold, run: () => exec("bold") },
    { label: "Italic", icon: Italic, run: () => exec("italic") },
    { label: "Heading", icon: Heading2, run: () => exec("formatBlock", "<h3>") },
    { label: "Bulleted list", icon: List, run: () => exec("insertUnorderedList") },
    { label: "Numbered list", icon: ListOrdered, run: () => exec("insertOrderedList") },
  ];

  return (
    <div className="flex flex-col gap-1.5">
      <span id={`${id}-label`} className="text-sm leading-snug font-medium">
        {label}
      </span>
      <div className="overflow-hidden rounded-lg border border-transparent bg-field transition-[color,box-shadow] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
        {/* Native buttons: onMouseDown keeps the text selection while formatting. */}
        <div role="toolbar" aria-label={`${label} formatting`} className="flex flex-wrap gap-0.5 bg-surface-mid p-1">
          {commands.map((c) => (
            <button
              key={c.label}
              type="button"
              aria-label={c.label}
              title={c.label}
              onMouseDown={(e) => e.preventDefault()}
              onClick={c.run}
              className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
            >
              <c.icon aria-hidden className="size-4" />
            </button>
          ))}
        </div>
        <div
          ref={ref}
          id={id}
          role="textbox"
          aria-multiline="true"
          aria-labelledby={`${id}-label`}
          aria-describedby={describedBy}
          contentEditable
          suppressContentEditableWarning
          onInput={(e) => onChange(e.currentTarget.innerHTML)}
          className={cn(
            "min-h-40 w-full px-3 py-2.5 text-base leading-relaxed outline-none md:text-sm",
            "[&_h3]:mt-3 [&_h3]:mb-1 [&_h3]:font-sans [&_h3]:text-lg [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:ps-6 [&_p]:my-1.5 [&_ul]:list-disc [&_ul]:ps-6",
          )}
        />
      </div>
    </div>
  );
}

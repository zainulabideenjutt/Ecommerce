import type { ComponentProps } from "react";
import { cx } from "./cx";

export type BadgeTone = "neutral" | "sale" | "success" | "count";

const tones: Record<BadgeTone, string> = {
  neutral: "bg-surface text-ink ring-1 ring-inset ring-line",
  sale: "bg-sale text-white",
  success: "bg-primary-soft text-ink",
  count: "min-w-5 h-5 justify-center rounded-full bg-sale px-1.5 text-[0.6875rem] leading-none text-white tabular-nums",
};

export function Badge({ tone = "neutral", className, ...props }: ComponentProps<"span"> & { tone?: BadgeTone }) {
  return (
    <span
      {...props}
      className={cx(
        "inline-flex items-center gap-1 font-semibold",
        tone !== "count" && "rounded-md px-2 py-0.5 text-xs",
        tones[tone],
        className,
      )}
    />
  );
}

import { cx } from "@/components/ui/cx";

// Zain Wear lockup: "Zain" in Marcellus with the i's dot drawn as a small diamond,
// followed by the rest of the name ("Wear") as small spaced capitals.
// Screen readers get the plain name; the styled letters are hidden from them.
export function Wordmark({
  name = "Zain Wear",
  inverse = false,
  className,
}: {
  name?: string;
  /** White logo for dark backgrounds (footer). */
  inverse?: boolean;
  className?: string;
}) {
  const [first = name, ...rest] = name.trim().split(/\s+/);
  const suffix = rest.join(" ");
  const index = first.indexOf("i");

  return (
    <span className={cx("inline-flex items-baseline whitespace-nowrap leading-none", inverse ? "text-on-primary" : "text-primary", className)}>
      <span className="sr-only">{name}</span>
      <span aria-hidden className="font-display tracking-[0.04em]">
        {index === -1 ? (
          first
        ) : (
          <>
            {first.slice(0, index)}
            <span className="relative inline-block">
              {"ı"}
              <span className="absolute top-[0.02em] left-1/2 size-[0.2em] -translate-x-1/2 rotate-45 bg-current" />
            </span>
            {first.slice(index + 1)}
          </>
        )}
      </span>
      {suffix ? (
        <span aria-hidden className="ms-[0.28em] font-sans text-[0.4em] font-semibold tracking-[0.26em] uppercase">
          {suffix}
        </span>
      ) : null}
    </span>
  );
}

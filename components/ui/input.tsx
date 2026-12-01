import { Input as InputPart, InputClear, InputGroup } from "@ui-sdk/react/input";
import Search from "lucide-react/icons/search";
import X from "lucide-react/icons/x";
import type { ComponentProps } from "react";
import { cx } from "./cx";

export const inputClass =
  "min-h-11 w-full rounded-(--radius-control) border border-line-strong bg-white px-3.5 text-base text-ink placeholder:text-muted " +
  "focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-primary " +
  "data-invalid:border-sale data-disabled:bg-surface data-disabled:opacity-70";

type InputProps = Omit<ComponentProps<typeof InputPart>, "className"> & { className?: string };

export function Input({ className, ...props }: InputProps) {
  return <InputPart {...props} className={cx(inputClass, className)} />;
}

// Search box with an icon and a clear button. Submits as a plain GET form, so it works before hydration.
export function SearchField({
  action = "/search",
  label,
  placeholder,
  defaultValue,
  className,
}: {
  action?: string;
  label: string;
  placeholder: string;
  defaultValue?: string;
  className?: string;
}) {
  return (
    <form action={action} method="get" role="search" className={className}>
      <InputGroup className="relative flex items-center">
        <Search aria-hidden className="pointer-events-none absolute start-3.5 size-[1.125rem] text-muted" />
        <InputPart
          type="search"
          name="q"
          aria-label={label}
          placeholder={placeholder}
          defaultValue={defaultValue}
          enterKeyHint="search"
          autoComplete="off"
          className={cx(
            inputClass,
            "bg-surface ps-10 pe-11 [&::-webkit-search-cancel-button]:appearance-none",
          )}
        />
        <InputClear
          aria-label="Clear search"
          className="absolute end-0.5 inline-flex size-10 items-center justify-center rounded-(--radius-control) text-muted hover:text-ink not-data-filled:hidden"
        >
          <X aria-hidden className="size-4" />
        </InputClear>
      </InputGroup>
    </form>
  );
}

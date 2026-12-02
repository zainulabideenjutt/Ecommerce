import Search from "lucide-react/icons/search";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { cn } from "@/lib/utils";

// GET search form; works before hydration.
export function SearchForm({
  action,
  label,
  placeholder,
  defaultValue,
  className,
}: {
  action: string;
  label: string;
  placeholder: string;
  defaultValue?: string;
  className?: string;
}) {
  return (
    <form action={action} method="get" role="search" className={cn("w-full", className)}>
      <InputGroup>
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
        <InputGroupInput type="search" name="q" aria-label={label} placeholder={placeholder} defaultValue={defaultValue} enterKeyHint="search" autoComplete="off" />
      </InputGroup>
    </form>
  );
}

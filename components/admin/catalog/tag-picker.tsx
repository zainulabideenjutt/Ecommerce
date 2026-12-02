"use client";

import ChevronsUpDown from "lucide-react/icons/chevrons-up-down";
import Plus from "lucide-react/icons/plus";
import X from "lucide-react/icons/x";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Field, FieldLabel } from "@/components/ui/field";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { adminFetch } from "@/client/admin-api";

export interface TagOption {
  id: number;
  name: string;
}

// Tags for search (FR-3.1): shadcn combobox. Chosen tags show as badges (remove with ×);
// type to find one, or pick "Add … as a new tag" to create it on the spot.
export function TagPicker({ tags: initial, value, onChange }: { tags: TagOption[]; value: number[]; onChange: (ids: number[]) => void }) {
  const [tags, setTags] = useState(initial);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);

  const chosen = value.map((id) => tags.find((t) => t.id === id)).filter((t): t is TagOption => Boolean(t));
  const q = query.trim();
  const available = tags.filter((t) => !value.includes(t.id));
  const canCreate = q.length >= 2 && !tags.some((t) => t.name.toLowerCase() === q.toLowerCase());

  async function create(name: string) {
    setCreating(true);
    try {
      const tag = await adminFetch<TagOption>("/tags", { json: { name } });
      setTags((list) => [...list, tag].sort((a, b) => a.name.localeCompare(b.name)));
      onChange([...value, tag.id]);
      setQuery("");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCreating(false);
    }
  }

  return (
    <Field>
      <FieldLabel htmlFor="tag-picker">Tags</FieldLabel>
      {chosen.length ? (
        <ul aria-label="Chosen tags" className="flex flex-wrap gap-1.5">
          {chosen.map((t) => (
            <li key={t.id}>
              <Badge variant="secondary" className="h-7 gap-0.5 pr-0.5 pl-2.5 text-sm">
                {t.name}
                <button
                  type="button"
                  aria-label={`Remove ${t.name}`}
                  onClick={() => onChange(value.filter((id) => id !== t.id))}
                  className="relative ml-0.5 inline-flex size-6 items-center justify-center rounded-full text-muted-foreground after:absolute after:-inset-2.5 hover:bg-background hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              </Badge>
            </li>
          ))}
        </ul>
      ) : null}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id="tag-picker"
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            disabled={creating}
            className="w-full justify-between font-normal text-muted-foreground"
          >
            {creating ? `Adding “${q}”…` : "Add a tag…"}
            <ChevronsUpDown className="opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-(--radix-popover-trigger-width) p-0" align="start">
          <Command>
            <CommandInput placeholder="Search or create a tag" value={query} onValueChange={setQuery} />
            <CommandList>
              <CommandEmpty>{canCreate ? null : "No tags match."}</CommandEmpty>
              <CommandGroup>
                {available.map((t) => (
                  <CommandItem
                    key={t.id}
                    value={t.name}
                    onSelect={() => {
                      onChange([...value, t.id]);
                      setQuery("");
                    }}
                  >
                    {t.name}
                  </CommandItem>
                ))}
                {canCreate ? (
                  <CommandItem
                    value={`__create__ ${q}`}
                    onSelect={() => {
                      setOpen(false);
                      void create(q);
                    }}
                  >
                    <Plus />
                    Add “{q}” as a new tag
                  </CommandItem>
                ) : null}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </Field>
  );
}

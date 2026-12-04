"use client";

import { useState } from "react";
import { FormField } from "@/components/admin/form-field";
import { Button } from "@/components/ui/button";
import SlidersHorizontal from "lucide-react/icons/sliders-horizontal";
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { FieldGroup } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { ApiError, adminFetch } from "@/client/admin-api";

const modes = [
  { value: "delta", label: "Add / remove" },
  { value: "setTo", label: "Set count" },
];

// FR-A2.2: every stock change is logged with an optional reason.
export function StockAdjustButton({
  variantId,
  label,
  stock,
  onDone,
}: {
  variantId: number;
  label: string;
  stock: number;
  onDone: (newStock: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"delta" | "setTo">("delta");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const n = Number(amount);
  const valid = amount.trim() !== "" && Number.isInteger(n) && (mode === "delta" ? n !== 0 : n >= 0);
  const after = valid ? (mode === "delta" ? stock + n : n) : null;

  async function save() {
    if (!valid) return setError(mode === "delta" ? "Enter a whole number, like 5 or -2." : "Enter the number you counted, 0 or more.");
    setBusy(true);
    setError(null);
    try {
      const res = await adminFetch<{ stock: number }>(`/variants/${variantId}/stock`, {
        method: "PATCH",
        json: { [mode]: n, note: note.trim() || null },
      });
      toast.success(`${label}: stock is now ${res.stock}`);
      onDone(res.stock);
      setOpen(false);
      setAmount("");
      setNote("");
    } catch (e) {
      setError(e instanceof ApiError ? (Object.values(e.fields)[0]?.[0] ?? e.message) : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" aria-label={`Adjust stock for ${label}`}>
          <SlidersHorizontal aria-hidden />
          Adjust
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-(--radix-popover-content-available-height) w-80 max-w-[calc(100vw-2rem)] overflow-y-auto">
        <PopoverHeader className="mb-3">
          <PopoverTitle>Adjust stock</PopoverTitle>
          <PopoverDescription>
            {label}: {stock} in stock now.
          </PopoverDescription>
        </PopoverHeader>
        <form
          noValidate
          onSubmit={(e) => {
            // The popover is portalled, but React still bubbles submit to the product editor's form.
            e.preventDefault();
            e.stopPropagation();
            void save();
          }}
        >
          <FieldGroup>
          <ToggleGroup
            type="single"
            variant="outline"
            spacing={0}
            aria-label="Change"
            value={mode}
            onValueChange={(v) => v && setMode(v as "delta" | "setTo")}
            className="w-full"
          >
            {modes.map((m) => (
              <ToggleGroupItem key={m.value} value={m.value} className="flex-1 data-[state=on]:bg-muted data-[state=on]:font-medium data-[state=on]:text-foreground">
                {m.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <FormField id={`adj-${variantId}`} label={mode === "delta" ? "Amount (use − to remove)" : "Counted stock"} errors={error ? [error] : []}>
            <Input id={`adj-${variantId}`} inputMode="numeric" autoComplete="off" placeholder={mode === "delta" ? "e.g. 10 or -2" : "e.g. 24"} value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d-]/g, ""))} />
          </FormField>
          <FormField id={`adj-note-${variantId}`} label="Reason (optional)">
            <Input id={`adj-note-${variantId}`} placeholder="e.g. New delivery, damaged" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
          </FormField>
          <p className="text-sm text-muted-foreground empty:hidden" aria-live="polite">
            {after === null ? "" : after < 0 ? `Only ${stock} in stock, so you can remove at most ${stock}.` : `Stock after this change: ${after}`}
          </p>
          <Button type="submit" disabled={busy} className="w-full">
            {busy ? <Spinner /> : null}
            Save stock
          </Button>
          </FieldGroup>
        </form>
      </PopoverContent>
    </Popover>
  );
}

"use client";

import { Wordmark } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogPanel, DialogTrigger } from "@/components/ui/dialog";
import { BottomSheet, Drawer, DrawerClose, DrawerTrigger } from "@/components/ui/drawer";
import { Input, SearchField } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toaster";
import { buttonClass } from "@/components/ui/button";
import { formatPKR } from "@/shared/money";

const sizes = [
  { value: "s", label: "Small" },
  { value: "m", label: "Medium" },
  { value: "l", label: "Large" },
  { value: "xl", label: "Extra large" },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line py-8">
      <h2 className="text-2xl text-primary">{title}</h2>
      <div className="mt-5 flex flex-wrap items-start gap-3">{children}</div>
    </section>
  );
}

export function UiPreview() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <Wordmark className="text-5xl" />
      <p className="mt-3 text-muted">Design system preview. Development only.</p>

      <Section title="Buttons">
        <Button>Add to bag</Button>
        <Button variant="secondary">Add to wishlist</Button>
        <Button variant="ghost">Cancel</Button>
        <Button variant="whatsapp">Chat on WhatsApp</Button>
        <Button disabled>Out of stock</Button>
        <Button onClick={() => new Promise((r) => setTimeout(r, 1500))}>Place order (pending)</Button>
      </Section>

      <Section title="Badges and prices">
        <Badge tone="sale">20% off</Badge>
        <Badge>New</Badge>
        <Badge tone="success">In stock</Badge>
        <Badge tone="count">3</Badge>
        <p className="flex items-baseline gap-2">
          <span className="text-lg font-semibold text-sale">{formatPKR(239900)}</span>
          <s className="text-muted">{formatPKR(299900)}</s>
        </p>
      </Section>

      <Section title="Fields">
        <label className="flex w-full max-w-sm flex-col gap-1.5">
          <span className="text-sm font-medium">Full name</span>
          <Input name="name" autoComplete="name" placeholder="e.g. Ayesha Khan" />
        </label>
        <Select label="Size" options={sizes} placeholder="Choose a size" className="w-full max-w-sm" />
        <SearchField label="Search products" placeholder="Search tracksuits…" className="w-full max-w-sm" />
      </Section>

      <Section title="Dialog, sheet and toast">
        <Dialog>
          <DialogTrigger className={buttonClass("secondary")}>Size chart</DialogTrigger>
          <DialogPanel title="Size chart" description="Chest and waist in inches.">
            <p>Small: chest 38, waist 30. Medium: chest 40, waist 32. Large: chest 42, waist 34.</p>
            <DialogClose className={buttonClass("primary", "md", "mt-6 w-full")}>Done</DialogClose>
          </DialogPanel>
        </Dialog>
        <Drawer>
          <DrawerTrigger className={buttonClass("secondary")}>Filters</DrawerTrigger>
          <BottomSheet
            title="Filters"
            description="Narrow down the results."
            footer={<DrawerClose className={buttonClass("primary", "lg", "w-full")}>Show results</DrawerClose>}
          >
            <Select label="Size" options={sizes} placeholder="Any size" />
          </BottomSheet>
        </Drawer>
        <Button variant="secondary" onClick={() => toast.success("Added to bag", { description: "Fleece tracksuit, size M" })}>
          Show toast
        </Button>
      </Section>
    </main>
  );
}

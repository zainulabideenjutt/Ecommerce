"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Wordmark } from "@/components/brand/logo";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { ChoiceChips, OptionSelect, SwitchField } from "@/components/admin/fields";
import { FormSheet } from "@/components/admin/form-sheet";
import { FormField } from "@/components/admin/form-field";
import { RichTextEditor } from "@/components/admin/rich-text-editor";
import { SortableGrid, SortableHandle } from "@/components/admin/sortable-grid";
import { SearchForm } from "@/components/search-form";
import { OrderStatusBadge } from "@/components/store/orders/order-parts";
import { StarRating } from "@/components/star-rating";
import { ThemeToggle } from "@/components/theme-toggle";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { formatPKR } from "@/shared/money";

const sizes = [
  { value: "s", label: "Small" },
  { value: "m", label: "Medium" },
  { value: "l", label: "Large" },
  { value: "xl", label: "Extra large" },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-wrap items-start gap-3">{children}</CardContent>
    </Card>
  );
}

// Every UI part on one page for agent-browser checks. Development only.
export function UiPreview() {
  const [size, setSize] = useState("m");
  const [on, setOn] = useState(true);
  const [chips, setChips] = useState(["m"]);
  const [order, setOrder] = useState(["1", "2", "3", "4"]);
  const [html, setHtml] = useState("<p>Soft <b>fleece</b> tracksuit.</p>");
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-10 sm:px-6">
      <div>
        <div className="flex items-center justify-between">
          <Wordmark className="text-4xl" />
          <ThemeToggle />
        </div>
        <CardDescription className="mt-2">shadcn/ui parts used in the store and admin. Development only.</CardDescription>
      </div>

      <Section title="Buttons">
        <Button>Add to bag</Button>
        <Button variant="outline">Add to wishlist</Button>
        <Button variant="secondary">Secondary</Button>
        <Button variant="ghost">Cancel</Button>
        <Button variant="destructive">Delete</Button>
        <Button disabled>Out of stock</Button>
        <Button size="lg">Place order</Button>
      </Section>

      <Section title="Badges and prices">
        <Badge variant="sale">20% off</Badge>
        <Badge>Default</Badge>
        <Badge variant="secondary">Draft</Badge>
        <Badge variant="outline">Featured</Badge>
        <Badge variant="destructive">Out of stock</Badge>
        <Badge variant="success">Active</Badge>
        <Badge variant="warning">2 left</Badge>
        <Badge variant="info">New</Badge>
        <Badge variant="highlight">Featured</Badge>
        <Badge variant="brand">Launching soon</Badge>
        <p className="flex items-baseline gap-2">
          <span className="text-lg font-semibold text-sale">{formatPKR(239900)}</span>
          <s className="text-sm text-muted-foreground">{formatPKR(299900)}</s>
        </p>
      </Section>

      <Section title="Fields">
        <div className="grid w-full gap-4 sm:grid-cols-2">
          <FormField id="dev-name" label="Full name">
            <Input id="dev-name" autoComplete="name" placeholder="e.g. Ayesha Khan" />
          </FormField>
          <FormField id="dev-phone" label="Phone" errors={["Enter a number like 0300 1234567"]}>
            <Input id="dev-phone" aria-invalid defaultValue="0300" />
          </FormField>
          <OptionSelect id="dev-size" label="Size" options={sizes} value={size} onValueChange={setSize} />
          <SearchForm action="/search" label="Search products" placeholder="Search tracksuits…" />
          <FormField id="dev-notes" label="Notes">
            <Textarea id="dev-notes" placeholder="Anything we should know?" />
          </FormField>
        </div>
      </Section>

      <Section title="Choices">
        <div className="w-full">
          <SwitchField id="dev-featured" label="Featured" hint="Shown on the home page." checked={on} onCheckedChange={setOn} />
        </div>
        <ChoiceChips label="Sizes" options={sizes} value={chips} onValueChange={setChips} />
      </Section>

      <Section title="Overlays and toast">
        <FormSheet title="Size chart" description="Chest and waist in inches." trigger={<Button variant="outline">Size chart</Button>}>
          <p className="text-sm">Small: chest 38, waist 30. Medium: chest 40, waist 32. Large: chest 42, waist 34.</p>
        </FormSheet>
        <Sheet>
          <SheetTrigger asChild>
            <Button variant="outline">Filters</Button>
          </SheetTrigger>
          <SheetContent side="bottom" className="max-h-[90dvh] rounded-t-2xl">
            <SheetHeader>
              <SheetTitle>Filters</SheetTitle>
              <SheetDescription>Narrow down the results.</SheetDescription>
            </SheetHeader>
            <div className="px-4">
              <OptionSelect id="dev-filter-size" label="Size" options={sizes} value={size} onValueChange={setSize} />
            </div>
            <SheetFooter>
              <SheetClose asChild>
                <Button size="lg">Show results</Button>
              </SheetClose>
            </SheetFooter>
          </SheetContent>
        </Sheet>
        <Button variant="outline" onClick={() => toast.success("Added to bag", { description: "Fleece tracksuit, size M" })}>
          Show toast
        </Button>
        <ConfirmDialog
          trigger={<Button variant="outline">Delete product</Button>}
          title="Delete this product?"
          description="It's removed from the shop."
          confirmLabel="Delete"
          pendingLabel="Deleting…"
          danger
          onConfirm={async () => {
            toast("Deleted");
          }}
        />
      </Section>

      <Section title="Rich text">
        <div className="w-full">
          <RichTextEditor id="dev-rte" label="Description" value={html} onChange={setHtml} />
        </div>
      </Section>

      <Section title="Sortable grid">
        <SortableGrid
          keys={order}
          onReorder={setOrder}
          itemLabel={(key) => `Tile ${key}`}
          aria-label="Demo tiles"
          className="w-full sm:grid-cols-4"
          itemClassName="flex aspect-square items-center justify-center rounded-lg border bg-muted text-2xl font-semibold"
        >
          {(key) => (
            <>
              {key}
              <SortableHandle aria-label={`Move tile ${key}`} className="absolute start-1.5 top-1.5 text-sm">
                ⠿
              </SortableHandle>
            </>
          )}
        </SortableGrid>
      </Section>

      <Section title="Star rating (Phase 17)">
        <StarRating rating={5} />
        <StarRating rating={4.6} />
        <StarRating rating={2} starClassName="size-6" />
      </Section>

      <Section title="Order status and payment (Phase 7)">
        <OrderStatusBadge status="pending_confirmation" label="Pending confirmation" />
        <OrderStatusBadge status="confirmed" label="Confirmed" />
        <OrderStatusBadge status="shipped" label="Shipped" />
        <OrderStatusBadge status="delivered" label="Delivered" />
        <OrderStatusBadge status="cancelled" label="Cancelled" />
        <RadioGroup defaultValue="cod" aria-label="Payment" className="w-full gap-3">
          <label htmlFor="dev-pay-cod" className="flex min-h-11 items-center gap-3 rounded-lg border p-4 has-data-checked:border-primary">
            <RadioGroupItem id="dev-pay-cod" value="cod" />
            Cash on Delivery
          </label>
          <label htmlFor="dev-pay-off" className="flex min-h-11 items-center gap-3 rounded-lg border p-4 opacity-70">
            <RadioGroupItem id="dev-pay-off" value="off" disabled />
            Unavailable method
          </label>
        </RadioGroup>
      </Section>
    </main>
  );
}

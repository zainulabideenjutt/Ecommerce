"use client";

import type { ReactTable, RowData, TableFeatures } from "@tanstack/react-table";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

// Renders a TanStack Table model with the shadcn Table (desktop). Pages show cards on phones.
export function DataTable<TFeatures extends TableFeatures, TData extends RowData>({
  table,
  label,
  className,
  rowTestId,
}: {
  table: ReactTable<TFeatures, TData>;
  label: string;
  className?: string;
  /** Optional data-testid per row (e.g. `order-row-<number>`). */
  rowTestId?: (row: TData) => string;
}) {
  return (
    <div className={cn("overflow-hidden rounded-xl border bg-card", className)}>
      <Table aria-label={label}>
        <TableHeader className="bg-muted/50">
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id} className="hover:bg-transparent">
              {group.headers.map((header) => (
                <TableHead key={header.id} className="h-10 px-4 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.map((row) => (
            <TableRow key={row.id} data-testid={rowTestId?.(row.original)}>
              {row.getAllCells().map((cell) => (
                <TableCell key={cell.id} className="px-4 py-3">
                  <table.FlexRender cell={cell} />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

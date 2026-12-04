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
    <div className={cn("overflow-hidden rounded-xl bg-card shadow-card", className)}>
      <Table aria-label={label}>
        <TableHeader className="bg-surface [&_tr]:border-0">
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id} className="border-0 hover:bg-transparent">
              {group.headers.map((header) => (
                <TableHead key={header.id} className="h-12 px-4 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.map((row) => (
            <TableRow key={row.id} data-testid={rowTestId?.(row.original)} className="border-0 even:bg-surface/50">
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

import { TablePageSkeleton } from "@/components/admin/page-skeletons";

export default function InventoryLoading() {
  return <TablePageSkeleton withAction={false} rows={5} />;
}

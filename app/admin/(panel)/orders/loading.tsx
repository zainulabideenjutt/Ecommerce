import { TablePageSkeleton } from "@/components/admin/page-skeletons";

export default function OrdersLoading() {
  return <TablePageSkeleton withSearch withAction={false} rows={6} />;
}

import { TablePageSkeleton } from "@/components/admin/page-skeletons";

export default function AdminCustomersLoading() {
  return <TablePageSkeleton withSearch withAction={false} rows={6} />;
}

import { TablePageSkeleton } from "@/components/admin/page-skeletons";

export default function ReturnsLoading() {
  return <TablePageSkeleton withSearch withAction={false} rows={6} />;
}

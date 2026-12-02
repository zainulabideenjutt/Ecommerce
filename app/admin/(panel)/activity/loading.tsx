import { TablePageSkeleton } from "@/components/admin/page-skeletons";

export default function ActivityLoading() {
  return <TablePageSkeleton withAction={false} rows={6} />;
}

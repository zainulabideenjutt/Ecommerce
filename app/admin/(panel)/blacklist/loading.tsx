import { TablePageSkeleton } from "@/components/admin/page-skeletons";

export default function BlacklistLoading() {
  return <TablePageSkeleton withSearch rows={5} />;
}

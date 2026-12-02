import { TablePageSkeleton } from "@/components/admin/page-skeletons";

export default function UsersLoading() {
  return <TablePageSkeleton withAction rows={4} />;
}

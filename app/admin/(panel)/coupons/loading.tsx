import { TablePageSkeleton } from "@/components/admin/page-skeletons";

export default function AdminCouponsLoading() {
  return <TablePageSkeleton withSearch withAction rows={5} />;
}

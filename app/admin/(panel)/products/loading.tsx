import { TablePageSkeleton } from "@/components/admin/page-skeletons";

export default function ProductsLoading() {
  return <TablePageSkeleton withSearch withAction rows={6} />;
}

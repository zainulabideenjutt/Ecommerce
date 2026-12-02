import { ListPageSkeleton } from "@/components/admin/page-skeletons";

export default function HomeSectionsLoading() {
  return <ListPageSkeleton rows={4} withAction={false} />;
}

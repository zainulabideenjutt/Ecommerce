import { ListPageSkeleton } from "@/components/admin/page-skeletons";

export default function MessagesLoading() {
  return <ListPageSkeleton rows={4} withAction={false} />;
}

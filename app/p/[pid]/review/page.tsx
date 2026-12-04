import { LiveReviewPage } from "@/components/review/LiveReviewPage";
import { isMilestoneDemo } from "@/components/milestone/milestone-data";
import { MockReviewPage } from "@/components/review/MockReviewPage";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ pid: string }>;
  searchParams: Promise<{ member?: string; mode?: string; item?: string }>;
}) {
  const { pid } = await params;
  const q = await searchParams;
  if (!isMilestoneDemo(pid))
    return (
      <LiveReviewPage
        key={`${pid}:${q.mode}:${q.item}`}
        pid={pid}
        mode={typeof q.mode === "string" ? q.mode : "inbox"}
        item={typeof q.item === "string" ? q.item : ""}
      />
    );
  return (
    <MockReviewPage
      pid={pid}
      member={typeof q.member === "string" ? q.member : ""}
      mode={typeof q.mode === "string" ? q.mode : "inbox"}
      item={typeof q.item === "string" ? q.item : ""}
    />
  );
}

import { LiveReviewPage } from "@/components/review/LiveReviewPage";
import { TaskHistoryPage } from "@/components/review/TaskHistoryPage";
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
  // 12/19：查看一個任務 → 回報紀錄頁（全部回報，越上面越新）
  if (!isMilestoneDemo(pid) && q.mode === "view" && typeof q.item === "string" && q.item)
    return <TaskHistoryPage key={`${pid}:${q.item}`} pid={pid} tid={q.item} />;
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

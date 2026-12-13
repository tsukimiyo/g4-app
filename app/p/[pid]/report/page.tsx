// owner: A | Week 2 progress report.
import { ProgressReport } from "@/components/report/ProgressReport";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ pid: string }>;
  searchParams: Promise<{
    task?: string;
    member?: string;
    kind?: string;
    review?: string;
    help?: string;
  }>;
}) {
  const { pid } = await params;
  const query = await searchParams;
  const taskId = typeof query.task === "string" ? query.task : "";
  const memberId = pid === "demo" && typeof query.member === "string" ? query.member : "";
  const kind = query.kind === "routine" ? "routine" : "free";
  const reviewId = typeof query.review === "string" ? query.review : "";
  return (
    <ProgressReport
      key={`${pid}:${taskId}:${memberId}:${kind}:${reviewId}`}
      pid={pid}
      taskId={taskId}
      memberId={memberId}
      kind={kind}
      reviewId={reviewId}
      openHelp={query.help === "1"}
    />
  );
}

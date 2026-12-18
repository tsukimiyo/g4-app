"use client";

// owner: A | Use in Milestone detail footer. Works independently of the old view component filename.
import Link from "next/link";
import { buttonClass } from "@/components/ui";
import { milestonePath } from "@/components/division/week2-milestone-api";
import {
  registerMockMilestoneScope,
  type MockMilestoneInfo,
} from "@/components/division/week2-mock-division";

export function Week2DivisionActions({
  pid,
  mid,
  mockMilestone,
  empty = false,
}: {
  pid: string;
  mid: string;
  mockMilestone?: MockMilestoneInfo;
  /** 這個 Milestone 還沒有任務：只顯示「新增分工」，直接到選新增方式的頁面 */
  empty?: boolean;
}) {
  const base = `${milestonePath({ pid, mid })}/division`;
  function register() {
    if (pid === "demo" && mockMilestone) registerMockMilestoneScope(mockMilestone);
  }
  if (empty)
    return (
      <Link
        href={`${base}/edit?mode=add`}
        onClick={register}
        className={buttonClass({ block: true })}
      >
        新增分工
      </Link>
    );
  return (
    // 12/19：「新增任務」併入「調整分工」（調整分工頁最下面有「新增任務」）
    <div className="grid grid-cols-2 gap-2">
      <Link href={`${base}/edit`} onClick={register} className={buttonClass({ block: true })}>
        調整分工
      </Link>
      <Link
        href={`${base}/frequency`}
        onClick={register}
        className={buttonClass({ block: true, variant: "ghost" })}
      >
        設定我的回報頻率
      </Link>
    </div>
  );
}

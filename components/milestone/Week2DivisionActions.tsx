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
}: {
  pid: string;
  mid: string;
  mockMilestone?: MockMilestoneInfo;
}) {
  const base = `${milestonePath({ pid, mid })}/division`;
  function register() {
    if (pid === "demo" && mockMilestone) registerMockMilestoneScope(mockMilestone);
  }
  return (
    <div className="grid grid-cols-3 gap-2">
      <Link
        href={`${base}/edit?mode=add`}
        onClick={register}
        className={buttonClass({ block: true })}
      >
        ＋ 新增任務
      </Link>
      <Link
        href={`${base}/edit`}
        onClick={register}
        className={buttonClass({ block: true, variant: "ghost" })}
      >
        調整任務
      </Link>
      <Link
        href={`${base}/frequency`}
        onClick={register}
        className={buttonClass({ block: true, variant: "ghost" })}
      >
        回報頻率
      </Link>
    </div>
  );
}

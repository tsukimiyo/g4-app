// owner：D
import { describe, expect, it } from "vitest";
import { finalReportHtml, MISSED_PEER_TEXT, missedPeerReviewers } from "@/lib/contrib/final-report";

const input = {
  project: { course: "多媒體", teamName: "第 4 組", title: "分工 App" },
  members: [
    { id: "a", displayName: "王小明" },
    { id: "b", displayName: "<b>小華</b>" },
  ],
  items: [
    {
      key: "1",
      kind: "owner" as const,
      title: "訪談",
      taskId: "t1",
      done: true,
      people: [{ memberId: "a", part: null }],
    },
    {
      key: "2",
      kind: "help" as const,
      title: "訪談",
      taskId: "t1",
      done: true,
      people: [{ memberId: "b", part: null }],
    },
  ],
  milestones: {
    milestones: [{ id: "00000000-0000-4000-8000-000000000001", name: "期中" }],
    taskMilestones: { t1: "00000000-0000-4000-8000-000000000001" },
  },
  counts: new Map([
    ["a", { reports: { done: 3, due: 5 }, reviews: { done: 1, due: 2 } }],
  ]),
  peer: [
    { reviewerId: "a", revieweeId: "a", score: 8, comment: "<script>x</script>" },
    { reviewerId: "a", revieweeId: "b", score: 9, comment: null },
  ],
  finalKind: "confirmed" as const,
  date: "2026/12/20",
};

describe("finalReportHtml", () => {
  const html = finalReportHtml(input);
  it("人 → 里程碑 → 任務；幫忙寫成幫忙「任務」", () => {
    expect(html).toContain("<h3>王小明</h3><h4>期中</h4><ul><li>訪談</li>");
    expect(html).toContain("幫忙「訪談」");
    expect(html).toContain("完成回報 3／5 期・完成檢查 1／2 次");
  });
  it("組員填的文字都會跳脫", () => {
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>小華</b>");
    expect(html).toContain("&lt;script&gt;");
  });
  it("沒交互評的人標示出來；自評另外標", () => {
    expect(missedPeerReviewers(input).map((m) => m.id)).toEqual(["b"]);
    expect(html).toContain(`&lt;b&gt;小華&lt;/b&gt;：${MISSED_PEER_TEXT}`);
    expect(html).toContain("王小明（自評）");
  });
  it("3 天到了沒確認：註明是草稿", () => {
    expect(finalReportHtml({ ...input, finalKind: "timeout" })).toContain("未經全組確認");
  });
});

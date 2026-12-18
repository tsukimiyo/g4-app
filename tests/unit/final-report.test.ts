// owner：D
import { describe, expect, it } from "vitest";
import {
  finalReportLines,
  finalReportText,
  lineCount,
  MISSED_PEER_TEXT,
  missedPeerReviewers,
  reportHeight,
  type ReportLine,
} from "@/lib/contrib/final-report";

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

const texts = (lines: ReportLine[]) => lines.map((l) => ("text" in l ? `${l.kind}:${l.text}` : l));

describe("finalReportLines（寄給助教的圖片內容）", () => {
  const lines = finalReportLines(input);
  it("人 → 里程碑 → 任務；幫忙寫成幫忙「任務」；最後是回報、檢查次數", () => {
    const t = texts(lines);
    const start = t.indexOf("person:王小明");
    expect(t.slice(start, start + 4)).toEqual([
      "person:王小明",
      "milestone:期中",
      "entry:訪談",
      "muted:完成回報 3／5 期・完成檢查 1／2 次",
    ]);
    expect(t).toContain("entry:幫忙「訪談」");
  });
  it("組員填的文字照原樣（畫成圖片，不會變成 HTML）", () => {
    expect(lines).toContainEqual({
      kind: "peerRow",
      who: "王小明（自評）",
      score: "8",
      comment: "<script>x</script>",
      missed: false,
    });
  });
  it("沒交互評的人標示出來；自評另外標", () => {
    expect(missedPeerReviewers(input).map((m) => m.id)).toEqual(["b"]);
    expect(texts(lines)).toContain(`para:<b>小華</b>：${MISSED_PEER_TEXT}。`);
    expect(lines).toContainEqual({
      kind: "peerRow",
      who: "<b>小華</b>",
      score: "—",
      comment: MISSED_PEER_TEXT,
      missed: true,
    });
  });
  it("3 天到了沒確認：註明是草稿", () => {
    const t = texts(finalReportLines({ ...input, finalKind: "timeout" }));
    expect(t.some((x) => typeof x === "string" && x.includes("未經全組確認"))).toBe(true);
  });
  it("純文字版（圖片畫不出來時放進信件內文）", () => {
    const text = finalReportText(lines);
    expect(text).toContain("【期末貢獻表】");
    expect(text).toContain("    ・幫忙「訪談」");
    expect(text).toContain("  王小明（自評）｜8｜<script>x</script>");
  });
});

describe("圖片高度估計", () => {
  it("中文一個字級寬、英數比較窄；超過寬度就多一行", () => {
    expect(lineCount("一二三", 20, 100)).toBe(1);
    expect(lineCount("一".repeat(10), 20, 100)).toBe(3);
    expect(lineCount("abcde", 20, 100)).toBe(1);
  });
  it("評語越長圖片越高；內容越多越高", () => {
    const base = reportHeight(finalReportLines(input));
    const long = finalReportLines({
      ...input,
      peer: [{ reviewerId: "a", revieweeId: "a", score: 8, comment: "很認真".repeat(80) }],
    });
    expect(reportHeight(long)).toBeGreaterThan(base);
    expect(base).toBeGreaterThan(500);
  });
});

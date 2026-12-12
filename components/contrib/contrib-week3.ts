// 貢獻表 Week 3：C 的 contributions API（幫忙、接手、協調、完工）＋回報與檢查次數。owner：B（spec-changes #44）
// 只列「做了什麼」，不做分數、比例、排行。
import { getJson } from "@/lib/api-client";
import { MOCK_MODE, mockMembers } from "@/lib/mock-mode";
import { ContributionsResponse } from "@/lib/schemas/week3-contributions";

export type Week3Contrib = ContributionsResponse["members"][number];

/** 顯示順序與名稱；owner＝回報 100% 時記的「完工」 */
export const KIND_LABELS = [
  ["owner", "完工"],
  ["help", "幫忙"],
  ["takeover", "接手"],
  ["coordination", "協調"],
] as const;

export function groupByKind(entries: Week3Contrib["contributions"]) {
  return KIND_LABELS.map(([kind, label]) => ({
    kind,
    label,
    items: entries.filter((e) => e.kind === kind).map((e) => e.content),
  }));
}

export async function loadWeek3Contributions(pid: string): Promise<Map<string, Week3Contrib>> {
  const body = MOCK_MODE
    ? mockContributions()
    : ContributionsResponse.parse(
        await getJson<unknown>(`/api/projects/${encodeURIComponent(pid)}/contributions`),
      );
  return new Map(body.members.map((m) => [m.memberId, m]));
}

function mockContributions(): ContributionsResponse {
  const at = "2026-12-11T09:00:00.000Z";
  const entry = (
    memberId: string,
    kind: Week3Contrib["contributions"][number]["kind"],
    content: string,
    n: number,
  ) => ({
    id: `mock-c-${n}`,
    memberId,
    kind,
    content,
    taskId: null,
    eventId: null,
    createdAt: at,
  });
  return {
    members: mockMembers.map((m, i) => ({
      memberId: m.id,
      displayName: m.displayName,
      reportCount: [4, 3, 5, 2, 1][i] ?? 0,
      reviewCount: [2, 3, 1, 2, 0][i] ?? 0,
      contributions: [
        ...(i === 0 ? [entry(m.id, "owner", "整理教授 feedback", 1)] : []),
        ...(i === 1
          ? [
              entry(m.id, "coordination", "出面協調事件", 2),
              entry(m.id, "help", "幫忙整理使用者測試紀錄", 3),
            ]
          : []),
        ...(i === 2 ? [entry(m.id, "takeover", "接手「整理測試結果」", 4)] : []),
      ],
    })),
  };
}

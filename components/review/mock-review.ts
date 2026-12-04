// owner: A | Session-only demo workflow. Not a production anonymity boundary.
import mockMembers from "@/mocks/members.json";
import { MOCK_WEEK2_CHANGED } from "@/components/division/week2-mock-division";
const demoMembers = mockMembers.members;
import { CheckinProgress } from "@/lib/schemas/week2-checkins";
import { z } from "zod";
const entry = z.object({
  id: z.string(),
  taskId: z.string(),
  memberId: z.string(),
  reviewerId: z.string(),
  progress: CheckinProgress,
  note: z.string(),
  createdAt: z.string(),
  round: z.union([z.literal(1), z.literal(2)]),
  status: z.enum(["pending", "accepted", "questioned", "escalated", "replaced"]),
  question: z.string(),
  previousQuestion: z.string(),
  dueAt: z.string().nullable(),
});
export type Review = z.infer<typeof entry>;
const key = "g4-app:demo:reviews:v1";
function guard(pid: string) {
  if (process.env.NODE_ENV === "production" || pid !== "demo")
    throw new Error("正式匿名檢查 API 尚未開放。");
}
export function readReviews(pid: string): Review[] {
  guard(pid);
  return z.array(entry).parse(JSON.parse(sessionStorage.getItem(key) ?? "[]"));
}
function write(pid: string, rows: Review[]) {
  guard(pid);
  sessionStorage.setItem(key, JSON.stringify(z.array(entry).parse(rows)));
  window.dispatchEvent(new Event(MOCK_WEEK2_CHANGED));
}
export function reviewerCandidates(ids: string[], author: string, excluded = "") {
  return ids.filter((id) => id !== author && id !== excluded);
}
export function reviewDecision(row: Review, question: string, now: number): Review {
  if (row.status !== "pending") throw new Error("此回報已檢查。");
  const text = question.trim();
  if (text.length > 200) throw new Error("疑問最多 200 字。");
  return {
    ...row,
    question: text,
    status: !text ? "accepted" : row.round === 2 ? "escalated" : "questioned",
    dueAt: text && row.round === 1 ? new Date(now + 2 * 86400000).toISOString() : null,
  };
}
export function finishReview(pid: string, id: string, reviewer: string, question: string) {
  const rows = readReviews(pid);
  const row = rows.find((r) => r.id === id);
  if (!row || row.reviewerId !== reviewer) throw new Error("找不到你的檢查項目。");
  write(
    pid,
    rows.map((r) => (r.id === id ? reviewDecision(row, question, Date.now()) : r)),
  );
}
export function pendingRereport(pid: string, id: string, member: string, task: string) {
  const row = readReviews(pid).find(
    (r) => r.id === id && r.memberId === member && r.taskId === task && r.status === "questioned",
  );
  if (!row) throw new Error("找不到待重新回報項目。");
  if (!row.dueAt || Date.parse(row.dueAt) <= Date.now()) throw new Error("已超過重新回報期限。");
  return row;
}
export function addReview(
  pid: string,
  input: { id: string; taskId: string; memberId: string; progress: number; note: string },
  previousId = "",
) {
  const rows = readReviews(pid);
  if (rows.some((r) => r.id === input.id)) return;
  const previous = previousId
    ? pendingRereport(pid, previousId, input.memberId, input.taskId)
    : null;
  const candidates = reviewerCandidates(
    demoMembers.map((m) => m.id),
    input.memberId,
    previous?.reviewerId,
  );
  const reviewerId = candidates[Math.floor(Math.random() * candidates.length)];
  if (!reviewerId) throw new Error("沒有可分派的檢查者。");
  const next = entry.parse({
    ...input,
    reviewerId,
    createdAt: new Date().toISOString(),
    round: previous ? 2 : 1,
    status: "pending",
    question: "",
    previousQuestion: previous?.question ?? "",
    dueAt: null,
  });
  write(pid, [
    ...rows.map((r) => (r.id === previousId ? { ...r, status: "replaced" as const } : r)),
    next,
  ]);
}
export function reviewHref(pid: string, member: string, mode = "inbox", item = "") {
  return `/p/${encodeURIComponent(pid)}/review?${new URLSearchParams({ member, mode, item })}`;
}

// Manual questions are separate from assigned review state and never trigger a recheck.
const manualEntry = z.object({
  id: z.string(),
  checkinId: z.string(),
  memberId: z.string(),
  askerId: z.string(),
  taskId: z.string(),
  question: z.string(),
  readAt: z.string().optional(),
});
export function readMockQuestions(pid: string) {
  guard(pid);
  return z.array(manualEntry).parse(JSON.parse(sessionStorage.getItem(`${key}:manual`) ?? "[]"));
}
export function askMockQuestion(pid: string, checkinId: string, askerId: string, question: string) {
  const target = readReviews(pid).find((r) => r.id === checkinId);
  const text = question.trim();
  if (
    !target ||
    !demoMembers.some((m) => m.id === askerId) ||
    target.memberId === askerId ||
    !text ||
    text.length > 200
  )
    throw new Error("無法送出這筆疑問。");
  const rows = readMockQuestions(pid);
  if (rows.some((r) => r.checkinId === checkinId && r.askerId === askerId))
    throw new Error("你已經對這筆回報提問過了。");
  sessionStorage.setItem(
    `${key}:manual`,
    JSON.stringify([
      ...rows,
      {
        id: crypto.randomUUID(),
        checkinId,
        memberId: target.memberId,
        askerId,
        taskId: target.taskId,
        question: text,
      },
    ]),
  );
  window.dispatchEvent(new Event(MOCK_WEEK2_CHANGED));
}

export function acknowledgeMockQuestion(pid: string, questionId: string, memberId: string) {
  const rows = readMockQuestions(pid);
  if (!rows.some((q) => q.id === questionId && q.memberId === memberId))
    throw new Error("找不到這筆疑問。");
  sessionStorage.setItem(
    `${key}:manual`,
    JSON.stringify(
      rows.map((q) =>
        q.id === questionId && q.memberId === memberId
          ? { ...q, readAt: q.readAt ?? new Date().toISOString() }
          : q,
      ),
    ),
  );
}

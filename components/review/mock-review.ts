// owner: A | Session-only demo workflow. Not a production anonymity boundary.
import mockMembers from "@/mocks/members.json";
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
}
export function reviewerCandidates(ids: string[], author: string, excluded = "") {
  return ids.filter((id) => id !== author && id !== excluded);
}
export function reviewDecision(row: Review, question: string, now: number): Review {
  if (row.status !== "pending") throw new Error("此回報已檢查。");
  const text = question.trim();
  if (text.length > 500) throw new Error("疑問最多 500 字。");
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

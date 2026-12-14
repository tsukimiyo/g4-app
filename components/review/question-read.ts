import type { ReceivedQuestion } from "@/lib/schemas/week2-reviews";
import type { Notification } from "@/lib/schemas/week2-notifications";

export function manualNotification(
  question: ReceivedQuestion,
  questions: readonly ReceivedQuestion[],
  notifications: readonly Notification[],
) {
  if (question.source !== "manual") return undefined;
  const same = questions.filter(
    (q) =>
      q.source === "manual" &&
      q.taskTitle === question.taskTitle &&
      q.question === question.question,
  );
  if (same.length !== 1) return undefined;
  const matches = notifications.filter(
    (n) =>
      n.kind === "review_question" &&
      n.title === `有組員對你在「${question.taskTitle}」的回報提出疑問`.slice(0, 100) &&
      n.body === question.question &&
      Date.parse(n.createdAt) >= Date.parse(question.reviewedAt),
  );
  return matches.length === 1 ? matches[0] : undefined;
}
function readKey(pid: string, userId: string, reviewId: string) {
  return `g4-app:question-read:${pid}:${userId}:${reviewId}`;
}
export function acknowledgeLocalQuestion(pid: string, userId: string, question: ReceivedQuestion) {
  if (question.source !== "manual") throw new Error("此疑問必須依重新回報流程處理。");
  localStorage.setItem(readKey(pid, userId, question.reviewId), "1");
}
export function pendingQuestions(
  pid: string,
  userId: string,
  questions: readonly ReceivedQuestion[],
  notifications: readonly Notification[],
) {
  return questions.filter((q) => {
    if (q.closed) return false; // 協調事件已結束
    if (q.source !== "manual") return q.round === 1 && !q.rechecked; // 第二次質疑看事件卡
    if (manualNotification(q, questions, notifications)?.readAt) return false;
    try {
      return localStorage.getItem(readKey(pid, userId, q.reviewId)) !== "1";
    } catch {
      return true;
    }
  });
}

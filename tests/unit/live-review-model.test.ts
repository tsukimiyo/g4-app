import { describe, expect, it } from "vitest";
import { canRecheck, helpStep } from "@/components/review/review-model";
import {
  RecheckInput,
  ReviewResultInput,
  AskQuestionInput,
  type ReceivedQuestion,
} from "@/lib/schemas/week2-reviews";
const q: ReceivedQuestion = {
  reviewId: "r",
  checkinId: "c",
  taskTitle: "task",
  source: "assigned",
  round: 1,
  question: "why",
  reviewedAt: "2026-12-04T00:00:00Z",
  recheckDueAt: "2026-12-06T00:00:00Z",
  rechecked: false,
};
const now = Date.parse("2026-12-05T00:00:00Z");
describe("live review contract", () => {
  it("allows only pending first assigned questions", () => {
    expect(canRecheck(q, now)).toBe(true);
    expect(canRecheck({ ...q, source: "manual" }, now)).toBe(false);
    expect(canRecheck({ ...q, round: 2 }, now)).toBe(false);
  });
  it("rejects expired and completed rechecks", () => {
    expect(canRecheck(q, Date.parse(q.recheckDueAt!))).toBe(false);
    expect(canRecheck({ ...q, rechecked: true }, now)).toBe(false);
    expect(canRecheck({ ...q, recheckDueAt: null }, now)).toBe(false);
  });
  it("finished tasks go through the recheck before asking for help", () => {
    expect(helpStep({ progress: 90 }, true)).toBe("help");
    expect(helpStep({ progress: 90 }, false)).toBe("help");
    expect(helpStep({ progress: 100 }, true)).toBe("recheck");
    expect(helpStep({ progress: 100 }, false)).toBeNull();
    expect(helpStep(undefined, true)).toBeNull();
  });
  it("requires recheck explanation", () => {
    expect(RecheckInput.safeParse({ progress: 50, note: " " }).success).toBe(false);
    expect(RecheckInput.safeParse({ progress: 50, note: "完成初稿" }).success).toBe(true);
  });
  it("limits questions to 200 characters", () => {
    expect(AskQuestionInput.safeParse({ question: "a".repeat(201) }).success).toBe(false);
    expect(ReviewResultInput.safeParse({ result: "question", question: " " }).success).toBe(false);
  });
});

import { manualNotification, pendingQuestions } from "@/components/review/question-read";
import type { Notification } from "@/lib/schemas/week2-notifications";
const manual: ReceivedQuestion = { ...q, source: "manual", recheckDueAt: null };
const notification: Notification = {
  id: "n",
  projectId: "p",
  kind: "review_question",
  title: `有組員對你在「${manual.taskTitle}」的回報提出疑問`,
  body: manual.question,
  link: null,
  createdAt: manual.reviewedAt,
  readAt: manual.reviewedAt,
};
it("hides read manual questions without removing pending assigned reviews", () => {
  expect(pendingQuestions("p", "u", [manual], [notification])).toEqual([]);
  expect(pendingQuestions("p", "u", [q], [notification])).toEqual([q]);
});
it("does not guess which notification belongs to duplicate questions", () => {
  expect(
    manualNotification(manual, [manual, { ...manual, reviewId: "r2" }], [notification]),
  ).toBeUndefined();
  expect(
    manualNotification(manual, [manual], [notification, { ...notification, id: "n2" }]),
  ).toBeUndefined();
});

import { describe, expect, it } from "vitest";
import { reviewerCandidates, reviewDecision, type Review } from "@/components/review/mock-review";
const initial: Review = {
  id: "r",
  taskId: "t",
  memberId: "a",
  reviewerId: "b",
  progress: 75,
  note: "",
  createdAt: "2026-12-03T00:00:00Z",
  round: 1,
  status: "pending",
  question: "",
  previousQuestion: "",
  dueAt: null,
};
describe("mock review workflow", () => {
  it("excludes author and previous reviewer", () =>
    expect(reviewerCandidates(["a", "b", "c"], "a", "b")).toEqual(["c"]));
  it("accepts a report", () => expect(reviewDecision(initial, "", 0).status).toBe("accepted"));
  it("requests a rereport within 48 hours", () =>
    expect(reviewDecision(initial, "請補充", 0)).toMatchObject({
      status: "questioned",
      dueAt: "1970-01-03T00:00:00.000Z",
    }));
  it("escalates a second question", () =>
    expect(reviewDecision({ ...initial, round: 2 }, "仍有疑問", 0)).toMatchObject({
      status: "escalated",
      dueAt: null,
    }));
  it("rejects a duplicate decision", () =>
    expect(() => reviewDecision({ ...initial, status: "accepted" }, "", 0)).toThrow());
});

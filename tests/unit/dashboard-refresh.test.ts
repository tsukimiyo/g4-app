import { describe, expect, it } from "vitest";
import {
  DASHBOARD_PARTS,
  partsToRefresh,
  type DashboardContext,
} from "@/components/dashboard/dashboard-refresh";
import { unreadFilter } from "@/components/chat/chat-model";
import { affectsActiveDivision } from "@/components/milestone/project-live-sources";
import type { LiveChange } from "@/lib/hooks/refresh-queue";

const ctx: DashboardContext = {
  myTaskIds: new Set(["mine"]),
  helpTaskIds: new Set(["helped"]),
  coordinationTaskIds: new Set(["disputed"]),
  meId: "me",
  hasQuestions: false,
};
const change = (
  table: LiveChange["table"],
  event: LiveChange["event"],
  row: LiveChange["row"],
): LiveChange => ({ table, event, row });

describe("partsToRefresh", () => {
  it("a teammate's report on an unrelated task reloads nothing", () => {
    expect(
      partsToRefresh(
        [
          change("checkins", "INSERT", { task_id: "other", member_id: "them" }),
          change("tasks", "UPDATE", { id: "other" }),
        ],
        ctx,
      ),
    ).toEqual([]);
  });
  it("my report reloads my tasks and my questions", () => {
    expect(
      partsToRefresh(
        [
          change("checkins", "INSERT", { task_id: "mine", member_id: "me" }),
          change("tasks", "UPDATE", { id: "mine" }),
        ],
        ctx,
      ),
    ).toEqual(["tasks", "reviews"]);
  });
  it("a co-assignee's report updates the shared task", () => {
    const row = { task_id: "mine", member_id: "them" };
    expect(partsToRefresh([change("checkins", "INSERT", row)], ctx)).toEqual(["tasks"]);
  });
  it("updates cards that show the task", () => {
    expect(partsToRefresh([change("tasks", "UPDATE", { id: "helped" })], ctx)).toEqual(["help"]);
    expect(partsToRefresh([change("tasks", "UPDATE", { id: "disputed" })], ctx)).toEqual([
      "coordination",
    ]);
  });
  it("review notifications reload reviews; others and read marks do not", () => {
    const parts = (event: LiveChange["event"], kind: string) =>
      partsToRefresh([change("notifications", event, { kind })], ctx);
    expect(parts("INSERT", "review_assigned")).toEqual(["notifications", "reviews"]);
    expect(parts("INSERT", "recheck_disputed")).toEqual(["notifications", "reviews"]);
    expect(parts("INSERT", "milestone_updated")).toEqual(["notifications"]);
    expect(parts("UPDATE", "review_assigned")).toEqual(["notifications"]);
  });
  it("events reload coordination, plus my questions that may have closed", () => {
    const changes = [change("events", "UPDATE", { id: "e" })];
    expect(partsToRefresh(changes, ctx)).toEqual(["coordination"]);
    expect(partsToRefresh(changes, { ...ctx, hasQuestions: true })).toEqual([
      "reviews",
      "coordination",
    ]);
  });
  it("accepted help can change assignees", () => {
    expect(partsToRefresh([change("help_request_groups", "UPDATE", {})], ctx)).toEqual([
      "tasks",
      "coordination",
      "help",
    ]);
  });
  it("falls back to everything when unsure", () => {
    expect(partsToRefresh(null, ctx)).toEqual(DASHBOARD_PARTS);
    const active = change("division_drafts", "UPDATE", { status: "active" });
    expect(partsToRefresh([active], ctx)).toEqual(DASHBOARD_PARTS);
    const report = change("checkins", "INSERT", { task_id: "other", member_id: "them" });
    expect(partsToRefresh([report], { ...ctx, meId: undefined })).toEqual(["reviews"]);
  });
});

describe("affectsActiveDivision", () => {
  it("ignores drafts being edited but not activation or deletion", () => {
    const draft = (status: string) => change("division_drafts", "UPDATE", { status });
    expect(affectsActiveDivision(draft("draft"))).toBe(false);
    expect(affectsActiveDivision(draft("pending"))).toBe(false);
    expect(affectsActiveDivision(draft("active"))).toBe(true);
    expect(affectsActiveDivision(draft("superseded"))).toBe(true);
    expect(affectsActiveDivision(change("division_drafts", "DELETE", null))).toBe(true);
    expect(affectsActiveDivision(change("tasks", "UPDATE", { status: "draft" }))).toBe(true);
  });
});

describe("unreadFilter", () => {
  it("uses each channel's own read time", () => {
    expect(
      unreadFilter([
        { id: "a", since: "2026-12-14T00:00:00+00:00" },
        { id: "b", since: "1970-01-01T00:00:00Z" },
      ]),
    ).toBe(
      'and(channel_id.eq.a,created_at.gt."2026-12-14T00:00:00+00:00"),and(channel_id.eq.b,created_at.gt."1970-01-01T00:00:00Z")',
    );
  });
});

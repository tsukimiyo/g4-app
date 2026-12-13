import { describe, expect, it } from "vitest";
import { projectReadSources } from "@/components/milestone/project-live-sources";

describe("A project realtime sources", () => {
  it("scopes all subscriptions to the project", () => {
    for (const view of ["milestone", "dashboard", "review", "frequency"] as const) {
      expect(projectReadSources("p1", view).every((s) => s.filter === "project_id=eq.p1")).toBe(
        true,
      );
    }
  });
  it("listens to activation and task changes", () => {
    expect(projectReadSources("p1", "milestone").map((s) => s.table)).toEqual([
      "tasks",
      "milestones",
      "division_drafts",
      "contributions",
    ]);
  });
  it("refreshes milestone assignees via project-visible contributions, not private help rows", () => {
    const sources = projectReadSources("p1", "milestone");
    expect(sources).toContainEqual({ table: "contributions", filter: "project_id=eq.p1" });
    expect(sources.map((s) => s.table)).not.toContain("help_request_groups");
    expect(sources.map((s) => s.table)).not.toContain("help_requests");
    for (const view of ["dashboard", "review", "frequency"] as const) {
      expect(projectReadSources("p1", view).map((s) => s.table)).not.toContain("contributions");
    }
  });
  it("refreshes private review inbox through permitted notifications and checkins", () => {
    for (const view of ["dashboard", "review"] as const) {
      const tables = projectReadSources("p1", view).map((s) => s.table);
      expect(tables).toContain("notifications");
      expect(tables).toContain("checkins");
      expect(tables).not.toContain("reviews");
    }
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  canRespondToHelp,
  createHelp,
  eventHref,
  hasHelpRequest,
  loadHelp,
  respondHelp,
} from "@/components/help/help-data";
import { getJson, postJson } from "@/lib/api-client";
import { coordinationDisplayStage } from "@/components/dashboard/dashboard-model";
import { projectReadSources } from "@/components/milestone/project-live-sources";
import type { MyHelpResult } from "@/lib/schemas/week3-help";

vi.mock("@/lib/api-client", () => ({ getJson: vi.fn(), postJson: vi.fn() }));
vi.mock("@/components/milestone/milestone-data", () => ({ loadMilestones: vi.fn() }));

const pid = "a0000000-0000-4000-8000-000000000001";
const other = "a0000000-0000-4000-8000-000000000002";
const taskId = "a0000000-0000-4000-8000-000000000003";
const item: MyHelpResult["sent"][number] = {
  id: other,
  projectId: pid,
  taskId,
  requesterId: other,
  content: "協助流程圖",
  status: "pending",
  askedAt: "2026-12-12T00:00:00Z",
  expiresAt: "2026-12-13T00:00:00Z",
  closedAt: null,
  eventId: null,
  taskTitle: "流程圖",
  requesterName: "組員",
  invitationId: null,
  myResponse: null,
};

beforeEach(() => vi.resetAllMocks());
describe("Week 3 live help adapter", () => {
  it("filters both lists by the current project", async () => {
    vi.mocked(getJson).mockResolvedValue({
      sent: [item, { ...item, projectId: other }],
      received: [{ ...item, projectId: other }],
    });
    expect(await loadHelp(pid)).toEqual({ sent: [item], received: [] });
  });
  it("posts trimmed content and validates the response", async () => {
    vi.mocked(postJson).mockResolvedValue({ request: item, myResponse: null });
    await createHelp(taskId, " 協助流程圖 ");
    expect(postJson).toHaveBeenCalledWith(`/api/tasks/${taskId}/help-requests`, {
      content: "協助流程圖",
    });
  });
  it("does not post blank requests", async () => {
    await expect(createHelp(taskId, "  ")).rejects.toThrow();
    expect(postJson).not.toHaveBeenCalled();
  });
  it("responds with invitation ID and API action, not group ID or member ID", async () => {
    vi.mocked(postJson).mockResolvedValue({
      request: { ...item, status: "accepted" },
      myResponse: "accepted",
    });
    await respondHelp(other, "accept");
    expect(postJson).toHaveBeenCalledWith(`/api/help-requests/${other}/respond`, {
      action: "accept",
    });
  });
  it("allows other invited members to respond after someone accepts, until expiry", () => {
    const invitation = { ...item, status: "accepted" as const, invitationId: other, myResponse: "pending" as const };
    const before = Date.parse("2026-12-12T12:00:00Z");
    expect(canRespondToHelp(invitation, before)).toBe(true);
    expect(canRespondToHelp({ ...invitation, myResponse: "declined" }, before)).toBe(false);
    expect(canRespondToHelp({ ...invitation, myResponse: "accepted" }, before)).toBe(false);
    expect(canRespondToHelp(invitation, Date.parse(item.expiresAt))).toBe(false);
    expect(canRespondToHelp({ ...invitation, status: "coordinated" }, before)).toBe(false);
  });
  it("keeps the existing single-request UI policy and allows unrelated tasks", () => {
    expect(hasHelpRequest({ sent: [{ ...item, status: "accepted" }], received: [] }, taskId)).toBe(
      true,
    );
    expect(hasHelpRequest({ sent: [item], received: [] }, other)).toBe(false);
  });
  it("links a real event ID and subscribes only to project-scoped help and events", () => {
    expect(eventHref(pid, other)).toBe(`/p/${pid}/events/${other}`);
    for (const table of ["events", "help_request_groups", "help_requests"]) {
      expect(projectReadSources(pid, "dashboard")).toContainEqual({
        table,
        filter: `project_id=eq.${pid}`,
      });
    }
  });
  it("keeps a red event red even with time remaining before email", () => {
    expect(
      coordinationDisplayStage(
        { severity: "red", deadlineAt: "2026-12-13T00:00:00Z" },
        new Date("2026-12-12T23:00:00Z"),
      ),
    ).toEqual({ escalated: true, label: "剩 1:00:00" });
  });
  it("does not turn live orange red before the server does; preserves mock behavior", () => {
    const deadlineAt = "2026-12-12T00:00:00Z";
    const now = new Date("2026-12-12T01:00:00Z");
    expect(coordinationDisplayStage({ severity: "orange", deadlineAt }, now).escalated).toBe(false);
    expect(coordinationDisplayStage({ deadlineAt }, now).escalated).toBe(true);
  });
});

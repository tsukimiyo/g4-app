import { describe, expect, it, vi } from "vitest";
import {
  acquireMilestoneLease,
  renewMilestoneLease,
  releaseMilestoneLease,
  openMilestoneDraft,
  saveMilestoneDraft,
  activateMilestoneDraft,
  canUseLease,
  leaseIdleMs,
  type HeldLease,
} from "@/components/division/week2-milestone-api";
import type { Week2Draft } from "@/lib/schemas/week2-division";
const pid = "3cdb9088-9609-42ce-9cf4-79ec0f165d50";
const mid = "9acc8149-4db1-44a0-b927-133cabbb5997";
const lockedBy = "b66cbb79-635a-49b4-b4cf-c5fb413f0909";
const lockToken = "60b4bc48-7a3f-488c-9e59-7d91689449fe";
const did = "4db39553-aafc-48a4-9601-86bbf8a28a74";
const scope = { pid, mid };
const at = Date.parse("2026-12-03T00:00:00Z");
const lease: HeldLease = {
  state: "held",
  milestoneId: mid,
  lockedBy,
  lockToken,
  expiresAt: new Date(at + 120000).toISOString(),
};
const draft: Week2Draft = {
  id: did,
  projectId: pid,
  milestoneId: mid,
  version: 1,
  source: "manual",
  importId: null,
  status: "draft",
  tasks: [],
  openQuestions: [],
  updatedAt: "2026-12-03T00:00:00.123456+00:00",
};

describe("Week 2 milestone lease and draft contracts", () => {
  it("expires idle sessions at the exact 2-minute boundary", () => {
    expect(leaseIdleMs(at, at + 119999)).toBe(119999);
    expect(canUseLease(lease, at, at + 119999)).toBe(true);
    expect(canUseLease(lease, at, at + 120000)).toBe(false);
  });
  it("honors server expiry even after activity", () => {
    expect(canUseLease(lease, at + 119999, at + 120000)).toBe(false);
  });
  it("acquires the milestone endpoint without sending a token", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(lease));
    expect(await acquireMilestoneLease(scope, fetcher)).toEqual(lease);
    expect(fetcher.mock.calls[0]?.[0]).toBe(`/api/projects/${pid}/milestones/${mid}/lock`);
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe("POST");
    expect(fetcher.mock.calls[0]?.[1]?.body).toBeUndefined();
  });
  it("reads the blocked member name from the 409 details", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json(
          {
            error: {
              code: "MILESTONE_LOCKED",
              message: "locked",
              details: { lockedBy, editorName: "品妤", expiresAt: lease.expiresAt },
            },
          },
          { status: 409 },
        ),
      );
    expect(await acquireMilestoneLease(scope, fetcher)).toMatchObject({
      state: "blocked",
      editorName: "品妤",
    });
  });
  it("sends actual elapsed idle time on renewal", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(lease));
    await renewMilestoneLease(scope, lease, 30000, fetcher);
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe("PATCH");
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual({
      lockToken,
      idleMs: 30000,
    });
  });
  it("does not accept an unexpected renewal token", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ ...lease, lockToken: did }));
    await expect(renewMilestoneLease(scope, lease, 30000, fetcher)).rejects.toMatchObject({
      code: "EDIT_LOCK_LOST",
    });
  });
  it("releases using the token and keepalive", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ state: "released" }));
    await releaseMilestoneLease(scope, lockToken, fetcher);
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ method: "DELETE", keepalive: true });
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual({ lockToken });
  });
  it("opens a draft scoped to the milestone", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ draft, warnings: [] }));
    await openMilestoneDraft(scope, lockToken, fetcher);
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual({
      milestoneId: mid,
      lockToken,
    });
  });
  it("rejects a draft from another milestone", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ draft: { ...draft, milestoneId: did }, warnings: [] }));
    await expect(openMilestoneDraft(scope, lockToken, fetcher)).rejects.toMatchObject({
      code: "INVALID_DRAFT",
    });
  });
  it("preserves revision precision on save and activation", async () => {
    const updated = { ...draft, updatedAt: "2026-12-03T00:01:00.123457+00:00" };
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ draft: updated, warnings: [] }))
      .mockResolvedValueOnce(
        Response.json({ status: "active", draftId: did, milestoneId: mid, taskCount: 0 }),
      );
    const result = await saveMilestoneDraft(scope, draft, [], lockToken, fetcher);
    await activateMilestoneDraft(scope, result.draft, lockToken, fetcher);
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual({
      tasks: [],
      lockToken,
      expectedUpdatedAt: draft.updatedAt,
    });
    expect(JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body))).toEqual({
      lockToken,
      expectedUpdatedAt: updated.updatedAt,
    });
    expect(fetcher.mock.calls[1]?.[0]).toBe(`/api/drafts/${did}/submit`);
  });
});

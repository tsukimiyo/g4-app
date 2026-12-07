// owner: A | Week 2 scoped division and lease client. Tokens stay in memory.
import { z } from "zod";
import { ApiErrorBody } from "@/lib/schemas/api";
import { DiscussionInput, DiscussionResult } from "@/lib/schemas/week2-imports";
import {
  MilestoneLeaseResult,
  RenewMilestoneLockInput,
  ReleaseMilestoneLockInput,
} from "@/lib/schemas/week2";
import {
  OpenWeek2DraftInput,
  UpdateWeek2DraftInput,
  SubmitWeek2DraftInput,
  Week2DraftWithWarnings,
  Week2SubmitResult,
  type Week2Draft,
} from "@/lib/schemas/week2-division";
import type { DraftTask } from "@/lib/schemas/division";

export const LEASE_IDLE_MS = 120_000;
export const LEASE_RENEW_MS = 30_000;
export const LEASE_POLL_MS = 3_000;
export type HeldLease = Extract<z.infer<typeof MilestoneLeaseResult>, { state: "held" }>;
export type BlockedLease = Extract<z.infer<typeof MilestoneLeaseResult>, { state: "blocked" }>;
export type MilestoneScope = { pid: string; mid: string };

export class Week2ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "Week2ApiError";
  }
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "操作失敗，請稍後再試。";
}

export function milestonePath({ pid, mid }: MilestoneScope) {
  return `/p/${encodeURIComponent(pid)}/milestones/${encodeURIComponent(mid)}`;
}
function lockPath({ pid, mid }: MilestoneScope) {
  return `/api/projects/${encodeURIComponent(pid)}/milestones/${encodeURIComponent(mid)}/lock`;
}

async function request<T>(
  path: string,
  method: string,
  schema: z.ZodType<T>,
  body?: unknown,
  fetcher: typeof fetch = fetch,
  keepalive = false,
): Promise<T> {
  let response: Response;
  try {
    response = await fetcher(path, {
      method,
      cache: "no-store",
      keepalive,
      ...(body === undefined
        ? {}
        : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new Week2ApiError("NETWORK_ERROR", "網路連線失敗，請重新取得資料確認操作結果。", 0);
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = ApiErrorBody.safeParse(payload);
    if (parsed.success) {
      const { code, message, details } = parsed.data.error;
      throw new Week2ApiError(code, message, response.status, details);
    }
    throw new Week2ApiError("HTTP_ERROR", `操作失敗（HTTP ${response.status}）`, response.status);
  }
  const parsed = schema.safeParse(payload);
  if (!parsed.success)
    throw new Week2ApiError(
      "INVALID_RESPONSE",
      "伺服器回傳格式不正確，請重新取得資料。",
      response.status,
    );
  return parsed.data;
}

// Discussion is intentionally independent of the milestone editing lease.
export async function openMilestoneDiscussion(
  { pid, mid }: MilestoneScope,
  fetcher: typeof fetch = fetch,
) {
  const input = DiscussionInput.parse({ milestoneId: mid });
  const result = await request(
    `/api/projects/${encodeURIComponent(pid)}/discussions`,
    "POST",
    DiscussionResult,
    input,
    fetcher,
  );
  if (result.channel.milestoneId !== mid)
    throw new Week2ApiError("INVALID_RESPONSE", "討論聊天室不屬於此 Milestone。", 0);
  return result;
}

export function leaseIdleMs(lastActivity: number, now: number) {
  return Math.max(0, Math.floor(now - lastActivity));
}
export function canUseLease(lease: HeldLease, lastActivity: number, now: number) {
  return (
    leaseIdleMs(lastActivity, now) < LEASE_IDLE_MS &&
    Number.isFinite(Date.parse(lease.expiresAt)) &&
    now < Date.parse(lease.expiresAt)
  );
}

function checkHeldScope(lease: HeldLease, scope: MilestoneScope) {
  if (lease.milestoneId !== scope.mid || !Number.isFinite(Date.parse(lease.expiresAt))) {
    throw new Week2ApiError("INVALID_LEASE", "編輯權回傳資料不符，請重新進入。", 0);
  }
  return lease;
}

export async function acquireMilestoneLease(
  scope: MilestoneScope,
  fetcher: typeof fetch = fetch,
): Promise<HeldLease | BlockedLease> {
  try {
    const result = await request(lockPath(scope), "POST", MilestoneLeaseResult, undefined, fetcher);
    if (result.state === "held") return checkHeldScope(result, scope);
    if (result.state === "blocked") return result;
    throw new Week2ApiError("EDIT_LOCK_LOST", "編輯權已失效。", 409);
  } catch (error) {
    if (error instanceof Week2ApiError && error.code === "MILESTONE_LOCKED") {
      const details =
        typeof error.details === "object" && error.details !== null ? error.details : {};
      const parsed = MilestoneLeaseResult.safeParse({ ...details, state: "blocked" });
      if (parsed.success && parsed.data.state === "blocked") return parsed.data;
      throw new Week2ApiError("INVALID_LEASE", "無法取得目前編輯者，請重新進入。", 409);
    }
    throw error;
  }
}

export async function renewMilestoneLease(
  scope: MilestoneScope,
  lease: HeldLease,
  idleMs: number,
  fetcher: typeof fetch = fetch,
): Promise<HeldLease> {
  const input = RenewMilestoneLockInput.parse({ lockToken: lease.lockToken, idleMs });
  const result = await request(lockPath(scope), "PATCH", MilestoneLeaseResult, input, fetcher);
  if (
    result.state !== "held" ||
    result.lockToken !== lease.lockToken ||
    result.lockedBy !== lease.lockedBy
  ) {
    throw new Week2ApiError("EDIT_LOCK_LOST", "編輯權已失效。", 409);
  }
  return checkHeldScope(result, scope);
}

export async function releaseMilestoneLease(
  scope: MilestoneScope,
  lockToken: string,
  fetcher: typeof fetch = fetch,
) {
  return request(
    lockPath(scope),
    "DELETE",
    MilestoneLeaseResult,
    ReleaseMilestoneLockInput.parse({ lockToken }),
    fetcher,
    true,
  );
}

function checkDraftScope(draft: Week2Draft, scope: MilestoneScope) {
  if (
    draft.projectId !== scope.pid ||
    draft.milestoneId !== scope.mid ||
    draft.status !== "draft"
  ) {
    throw new Week2ApiError("INVALID_DRAFT", "草稿不屬於目前 Milestone 或已生效。", 0);
  }
  return draft;
}

export async function openMilestoneDraft(
  scope: MilestoneScope,
  lockToken: string,
  fetcher: typeof fetch = fetch,
) {
  const input = OpenWeek2DraftInput.parse({ milestoneId: scope.mid, lockToken });
  const result = await request(
    `/api/projects/${encodeURIComponent(scope.pid)}/drafts`,
    "POST",
    Week2DraftWithWarnings,
    input,
    fetcher,
  );
  checkDraftScope(result.draft, scope);
  return result;
}

export async function saveMilestoneDraft(
  scope: MilestoneScope,
  draft: Week2Draft,
  tasks: DraftTask[],
  lockToken: string,
  fetcher: typeof fetch = fetch,
) {
  checkDraftScope(draft, scope);
  const input = UpdateWeek2DraftInput.parse({
    tasks,
    lockToken,
    expectedUpdatedAt: draft.updatedAt,
  });
  const result = await request(
    `/api/drafts/${encodeURIComponent(draft.id)}`,
    "PATCH",
    Week2DraftWithWarnings,
    input,
    fetcher,
  );
  checkDraftScope(result.draft, scope);
  if (result.draft.id !== draft.id) throw new Week2ApiError("INVALID_DRAFT", "草稿版本不符。", 0);
  return result;
}

export async function activateMilestoneDraft(
  scope: MilestoneScope,
  draft: Week2Draft,
  lockToken: string,
  fetcher: typeof fetch = fetch,
) {
  checkDraftScope(draft, scope);
  const input = SubmitWeek2DraftInput.parse({ lockToken, expectedUpdatedAt: draft.updatedAt });
  const result = await request(
    `/api/drafts/${encodeURIComponent(draft.id)}/submit`,
    "POST",
    Week2SubmitResult,
    input,
    fetcher,
  );
  if (
    result.draftId !== draft.id ||
    result.milestoneId !== scope.mid ||
    result.taskCount !== draft.tasks.length
  ) {
    throw new Week2ApiError(
      "INVALID_RESPONSE",
      "生效結果與目前草稿不符，請返回 Milestone 確認。",
      0,
    );
  }
  return result;
}

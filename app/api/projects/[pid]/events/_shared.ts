import "server-only";
import { ApiError } from "@/lib/api/http";
import { disputeEntries, taEmailSetup } from "@/lib/events/dispute";
import { endVoteResult, eventDeadline, majorityNeeded, proposalVoteResult } from "@/lib/rules/event-rules";
import { Week3Event, Week3EventDetail } from "@/lib/schemas/week3-events";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/types";
type Row = Database["public"]["Tables"]["events"]["Row"];
type Db = ReturnType<typeof createAdminClient>;
const ms = (v: string | null) => v === null ? null : Date.parse(v);
export function eventDto(e: Row) {
  const deadline = eventDeadline({ startedAt: Date.parse(e.started_at), redAt: ms(e.red_at), resolvedAt: ms(e.resolved_at), emailedAt: ms(e.emailed_at) });
  return Week3Event.parse({ id: e.id, projectId: e.project_id, taskId: e.task_id, type: e.type, reason: e.reason,
    involvedMemberIds: e.involved_member_ids, coordinatorId: e.coordinator_id, status: e.status, severity: e.severity,
    startedAt: e.started_at, redAt: e.red_at, resolvedAt: e.resolved_at, emailedAt: e.emailed_at,
    expiresAt: deadline === null ? null : new Date(deadline).toISOString(), endVoteStartedBy: e.end_vote_started_by,
    endVoteStartedAt: e.end_vote_started_at, aiSummary: e.ai_summary, aiProposals: e.ai_proposals,
    proposalVersion: e.proposal_version, adoptedProposalId: e.adopted_proposal_id, adoptedAt: e.adopted_at, adoptedDraftId: e.adopted_draft_id });
}
export async function getEvent(db: Db, pid: string, eid: string) {
  const { data, error } = await db.from("events").select("*").eq("project_id", pid).eq("id", eid).maybeSingle();
  if (error) throw error;
  if (!data) throw new ApiError(404, "EVENT_NOT_FOUND", "找不到事件");
  return data;
}
export async function eventDetail(db: Db, e: Row, memberId: string) {
  const [members, votes, channel, disputes, taEmail] = await Promise.all([
    db.from("members").select("id").eq("project_id", e.project_id),
    db.from("event_votes").select("*").eq("event_id", e.id),
    db.from("channels").select("id").eq("event_id", e.id).maybeSingle(),
    disputeEntries(db, [e.source_key]),
    taEmailSetup(db, e.project_id),
  ]);
  if (members.error) throw members.error;
  if (votes.error) throw votes.error;
  if (channel.error) throw channel.error;
  const memberIds = members.data.map(m => m.id);
  const event = eventDto(e);
  // 結束投票：橘色記在 version 0、紅色記在 version 1（D 12/13，紅色也可以投票結束）
  const ends = votes.data.filter(v => v.vote_type === "end" && v.version === (e.red_at === null ? 0 : 1));
  const proposals = votes.data.filter(v => v.vote_type === "proposal" && v.version === e.proposal_version);
  const endVote = e.end_vote_started_by && e.end_vote_started_at ? endVoteResult({ memberIds, initiatorId: e.end_vote_started_by,
    initiatedAt: Date.parse(e.end_vote_started_at), votes: ends.map(v => ({ memberId: v.member_id, choice: v.choice === "yes", at: Date.parse(v.updated_at) })) }) : null;
  const proposalVote = proposalVoteResult({ memberIds, proposalIds: event.aiProposals.map(p => p.id), version: e.proposal_version,
    votes: proposals.map(v => ({ memberId: v.member_id, choice: v.choice, at: Date.parse(v.updated_at), version: v.version })) });
  return Week3EventDetail.parse({ event, channelId: channel.data?.id ?? null, memberCount: memberIds.length, needed: majorityNeeded(memberIds.length), endVote,
    proposalVote: { ...proposalVote, adoptedId: e.adopted_proposal_id }, myEndVote: ends.find(v => v.member_id === memberId)?.choice ?? null,
    myProposalVote: proposals.find(v => v.member_id === memberId)?.choice ?? null,
    dispute: disputes.get(e.source_key), taEmail,
    canSubmit: e.adopted_draft_id !== null && e.resolved_at === null && e.emailed_at === null && event.expiresAt !== null && Date.parse(event.expiresAt)>Date.now() && (e.coordinator_id === null || e.coordinator_id === memberId) });
}
export function eventRpcError(error: { message: string }): never {
  const messages: Record<string, string> = {
    EVENT_NOT_OPEN: "事件已結束或無法處理", EVENT_EXPIRED: "事件已超過處理期限", EVENT_WRONG_STAGE: "目前階段不能進行此操作",
    EVENT_ALREADY_CLAIMED: "已有組員出面協調", END_VOTE_ALREADY_STARTED: "已發起協調結束投票", END_VOTE_NOT_STARTED: "尚未發起協調結束投票",
    VOTE_ALREADY_FINALIZED: "投票結果已確定", STALE_PROPOSAL_VERSION: "方案版本已更新，請重新整理",
  };
  if (error.message === "EVENT_NOT_FOUND") throw new ApiError(404, error.message, "找不到事件");
  if (error.message === "NOT_MEMBER") throw new ApiError(403, error.message, "你不是這個專題的組員");
  if (["VOTE_INVALID", "EVENT_ACTION_INVALID"].includes(error.message)) throw new ApiError(400, error.message, "投票或操作不正確");
  if (messages[error.message]) throw new ApiError(409, error.message, messages[error.message]);
  throw error;
}

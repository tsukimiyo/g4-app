// 期末貢獻表確認與互評：前端讀寫（寫入一律經 API）。owner：D（12/13 組上需求；12/19 改成同意／拒絕、加上互評）
// Mock 模式沒有這個功能（回傳 null）。
import { getJson, postJson } from "@/lib/api-client";
import { MOCK_MODE } from "@/lib/mock-mode";
import {
  ContributionReviewResponse,
  UpdateContributionReviewResponse,
  VoteContributionReviewResponse,
  type ContributionReview,
  type ContributionVoteChoice,
} from "@/lib/schemas/week3-contribution-review";
import { PeerReviewResponse, type PeerReviewEntry } from "@/lib/schemas/week4-peer-review";
import { createClient } from "@/lib/supabase/client";

const base = (pid: string) => `/api/projects/${encodeURIComponent(pid)}/contribution-review`;
const parse = (body: unknown) => ContributionReviewResponse.parse(body).review;

export async function loadContribReview(pid: string): Promise<ContributionReview | null> {
  if (MOCK_MODE) return null;
  return parse(await getJson<unknown>(base(pid)));
}

/** 這個聊天室是不是「貢獻表確認」聊天室（不是的話不用打 API） */
export async function isContribReviewChannel(cid: string): Promise<boolean> {
  if (MOCK_MODE) return false;
  const { data, error } = await createClient()
    .from("contribution_reviews")
    .select("project_id")
    .eq("channel_id", cid)
    .maybeSingle();
  if (error) return false;
  return data !== null;
}

export async function updateContribReview(
  pid: string,
  expectedVersion: number,
): Promise<UpdateContributionReviewResponse> {
  return UpdateContributionReviewResponse.parse(
    await postJson<unknown>(`${base(pid)}/update`, { expectedVersion }),
  );
}

export async function voteContribReview(
  pid: string,
  version: number,
  choice: ContributionVoteChoice,
): Promise<VoteContributionReviewResponse> {
  return VoteContributionReviewResponse.parse(
    await postJson<unknown>(`${base(pid)}/vote`, { version, choice }),
  );
}

// ---------- 互評（12/19 組上決議） ----------

const peerBase = (pid: string) => `/api/projects/${encodeURIComponent(pid)}/peer-review`;

export async function loadPeerReview(pid: string) {
  return PeerReviewResponse.parse(await getJson<unknown>(peerBase(pid))).peerReview;
}

export async function submitPeerReview(pid: string, items: PeerReviewEntry[]) {
  return PeerReviewResponse.parse(await postJson<unknown>(peerBase(pid), { items })).peerReview;
}

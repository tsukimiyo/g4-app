"use client";

// 期末互評（12/19 組上決議）。owner：D
// 每位組員（含自己）0–10 分必填、評語選填；只有自己看得到自己填的，別人的分數與評語只會寄給助教。
// 期限前可以修改；寄給助教之後就不能改。
import { useEffect, useState } from "react";
import { deadlineText } from "@/components/contrib/MilestoneList";
import { loadPeerReview, submitPeerReview } from "@/components/contrib/contrib-review-data";
import { PageHeader } from "@/components/nav/PageHeader";
import { Avatar, Banner, Button, Textarea } from "@/components/ui";
import type { PeerReviewState } from "@/lib/schemas/week4-peer-review";

type Answer = { score: number | null; comment: string };

export function PeerReviewPage({ pid }: { pid: string }) {
  const [state, setState] = useState<PeerReviewState | null>(null);
  const [failed, setFailed] = useState(false);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    loadPeerReview(pid).then(
      (s) => {
        setState(s);
        setAnswers(answersOf(s));
      },
      () => setFailed(true),
    );
  }, [pid]);

  const back = `/p/${encodeURIComponent(pid)}/personal`;
  if (failed)
    return (
      <main>
        <PageHeader title="期末互評" back={back} />
        <div className="px-5 py-4">
          <Banner tone="danger" title="讀取互評失敗，請重新整理" />
        </div>
      </main>
    );
  if (!state)
    return (
      <main>
        <PageHeader title="期末互評" back={back} />
        <p className="px-5 py-4 text-sm text-ink-muted">讀取中…</p>
      </main>
    );

  const open = state.status === "open";
  const missing = state.members.filter((m) => answers[m.id]?.score == null).length;

  function set(id: string, patch: Partial<Answer>) {
    setSaved(false);
    setAnswers((a) => ({ ...a, [id]: { ...(a[id] ?? { score: null, comment: "" }), ...patch } }));
  }

  async function submit() {
    if (!state) return;
    setBusy(true);
    setError(null);
    try {
      const next = await submitPeerReview(
        pid,
        state.members.map((m) => ({
          revieweeId: m.id,
          score: answers[m.id]!.score!,
          comment: answers[m.id]?.comment.trim() || null,
        })),
      );
      setState(next);
      setAnswers(answersOf(next));
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "送出失敗，請再試一次");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <PageHeader title="期末互評" back={back} />
      <div className="space-y-4 px-5 py-4">
        {state.status === "not_open" && (
          <Banner tone="info" title="專題截止日到了才能互評" />
        )}
        {state.status === "closed" && (
          <Banner tone="info" title="互評已經結束並寄給助教了" />
        )}
        {open && (
          <div className="space-y-1 text-xs text-ink-muted">
            {state.deadlineAt && (
              <p className="font-bold text-ink">{deadlineText(state.deadlineAt)} 前完成</p>
            )}
            <p>每位組員（包含自己）都要評分，0 到 10 分；評語可以不寫。</p>
            <p>只有助教看得到大家的評分與評語，組員彼此看不到。期限前可以修改。</p>
          </div>
        )}
        {state.status !== "not_open" && (
          <ul className="space-y-3">
            {state.members.map((m) => {
              const a = answers[m.id] ?? { score: null, comment: "" };
              const self = m.id === state.myId;
              return (
                <li key={m.id} className="rounded-card border border-line p-3">
                  <div className="mb-2 flex items-center gap-2 text-sm font-bold">
                    <Avatar member={m} size="sm" />
                    {self ? `${m.displayName}（自評）` : m.displayName}
                    <span className="ml-auto text-base tabular-nums">
                      {a.score === null ? (
                        <span className="text-xs font-normal text-warn">還沒評分</span>
                      ) : (
                        `${a.score} 分`
                      )}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={10}
                    step={1}
                    value={a.score ?? 5}
                    disabled={!open}
                    aria-label={`${m.displayName}的分數`}
                    // 沒動過也要算有評分：點一下滑桿（不管有沒有移動）就記下目前的分數
                    onChange={(e) => set(m.id, { score: Number(e.target.value) })}
                    onPointerUp={(e) => set(m.id, { score: Number(e.currentTarget.value) })}
                    className="w-full accent-brand"
                  />
                  <div className="flex justify-between text-[11px] text-ink-muted">
                    <span>0</span>
                    <span>10</span>
                  </div>
                  <Textarea
                    rows={2}
                    maxLength={500}
                    value={a.comment}
                    disabled={!open}
                    placeholder="評語（選填）"
                    aria-label={`給${m.displayName}的評語`}
                    onChange={(e) => set(m.id, { comment: e.target.value })}
                    className="mt-2"
                  />
                </li>
              );
            })}
          </ul>
        )}
        {open && (
          <div className="space-y-2">
            {missing > 0 && (
              <p className="text-xs text-warn">還有 {missing} 位組員沒評分</p>
            )}
            <Button block loading={busy} disabled={missing > 0} onClick={() => void submit()}>
              {state.mine ? "更新我的互評" : "送出互評"}
            </Button>
            {saved && (
              <p role="status" className="text-xs text-ink-muted">
                已送出。期限前還可以修改。
              </p>
            )}
            {error && <Banner tone="danger" title={error} />}
          </div>
        )}
      </div>
    </main>
  );
}

function answersOf(s: PeerReviewState): Record<string, Answer> {
  return Object.fromEntries(
    s.members.map((m) => {
      const r = s.mine?.find((x) => x.revieweeId === m.id);
      return [m.id, { score: r?.score ?? null, comment: r?.comment ?? "" }];
    }),
  );
}

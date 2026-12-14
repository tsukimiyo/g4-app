"use client";

// 事件頁：橘／紅、倒數、我來協調、協調結束投票、紅色事件的 AI 方案投票。owner：B（spec-changes #44）
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/nav/PageHeader";
import { SectionLabel } from "@/components/nav/labels";
import { Avatar, Banner, Button, buttonClass, cx } from "@/components/ui";
import { AiLabel } from "@/components/ui/AiLabel";
import { MOCK_MODE } from "@/lib/mock-mode";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import type { Week3EventDetail } from "@/lib/schemas/week3-events";
import { EndVote } from "./EndVote";
import { DisputeHistory } from "./DisputeHistory";
import { ProposalChanges } from "./ProposalChanges";
import { TaEmailWarning } from "./TaEmailWarning";
import { actOnEvent, loadEvent, type EventPage } from "./event-data";
import {
  countdown,
  deadlineLabel,
  eventTitle,
  isOpen,
  permissions,
  proposalText,
  reasonText,
  statusText,
} from "./event-model";
import { proposalTasks } from "./proposal-changes";

export function EventView({ pid, eid, mock }: { pid: string; eid: string; mock?: string }) {
  const base = `/p/${encodeURIComponent(pid)}`;
  const [page, setPage] = useState<EventPage | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actError, setActError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const router = useRouter();

  const reload = useCallback(() => {
    return loadEvent(pid, eid, mock).then(
      (p) => {
        setPage(p);
        setLoadError(null);
      },
      (e: unknown) => setLoadError(e instanceof Error ? e.message : "讀取事件失敗"),
    );
  }, [pid, eid, mock]);
  useEffect(() => void reload(), [reload]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  useLiveRefresh(
    [
      { table: "events", filter: `id=eq.${eid}` },
      { table: "event_votes", filter: `event_id=eq.${eid}` },
    ],
    reload,
    { enabled: !MOCK_MODE },
  );

  async function act(key: string, run: () => Promise<Week3EventDetail>) {
    setBusy(key);
    setActError(null);
    try {
      const detail = await run();
      setPage((old) => old && { ...old, detail });
      // 我來協調：C 會開一個全組的協調聊天室，直接帶過去
      if (key === "claim" && detail.channelId) {
        router.push(`${base}/chat/${encodeURIComponent(detail.channelId)}`);
      }
    } catch (e) {
      setActError(e instanceof Error ? e.message : "操作失敗，請再試一次");
      reload();
    } finally {
      setBusy(null);
    }
  }

  // 有事件聊天室（有人協調或已轉紅色）→ 返回聊天室；大家都是在聊天室裡討論，看完投票要回去
  const channelId = page?.detail.channelId ?? null;
  const chatHref = channelId ? `${base}/chat/${encodeURIComponent(channelId)}` : null;
  const header = (
    <PageHeader
      title={page ? eventTitle(page.detail.event) : "事件"}
      back={chatHref ?? `${base}/personal`}
      backLabel={chatHref ? "返回聊天室" : "返回個人"}
    />
  );
  if (loadError) {
    return (
      <main>
        {header}
        <div className="space-y-3 p-5">
          <Banner tone="danger" title={loadError} />
          <Button variant="ghost" block onClick={reload}>
            重新整理
          </Button>
        </div>
      </main>
    );
  }
  if (!page) {
    return (
      <main>
        {header}
        <p role="status" className="p-5 text-sm text-ink-muted">
          讀取中…
        </p>
      </main>
    );
  }

  const { detail, people, task } = page;
  const { event } = detail;
  const me = people.me;
  const can = permissions(detail, me.id, now);
  const open = isOpen(event, now);
  const red = event.severity === "red";
  const person = (memberId: string | null) => people.members.find((m) => m.id === memberId);
  const involved = event.involvedMemberIds.map(person).filter((m) => m !== undefined);
  const coordinator = person(event.coordinatorId);
  const left = open ? countdown(event.expiresAt, now) : null;
  const run = (action: Parameters<typeof actOnEvent>[2]) => () => actOnEvent(pid, eid, action);

  if (event.resolvedAt) {
    return (
      <main className="pb-8">
        {header}
        <div className="flex flex-col items-center px-5 pt-16 text-center">
          <span
            aria-hidden
            className="flex size-16 items-center justify-center rounded-full bg-ok-soft text-3xl font-bold text-ok"
          >
            ✓
          </span>
          <h2 className="mt-4 text-xl font-bold">{red ? "事件已解決" : "協調結束"}</h2>
          <p className="mt-2 text-sm break-words text-ink-muted">
            「{task?.title ?? "任務"}」
            {event.adoptedProposalId
              ? "已採用方案"
              : red
                ? "全組過半同意結束事件"
                : "全組過半同意結束協調"}
            ，這個事件已經解決。
          </p>
          {detail.canSubmit && task?.milestoneId && (
            <Link
              href={`${base}/milestones/${encodeURIComponent(task.milestoneId)}/division/edit`}
              className={cx(buttonClass({ block: true }), "mt-8")}
            >
              看採用方案的分工草稿
            </Link>
          )}
          <Link
            href={chatHref ?? `${base}/personal`}
            className={cx(
              buttonClass({ variant: detail.canSubmit ? "ghost" : "primary", block: true }),
              detail.canSubmit ? "mt-2" : "mt-8",
            )}
          >
            {chatHref ? "回聊天室" : "回個人頁"}
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="pb-8">
      {header}
      <div className="space-y-4 px-5 py-4">
        {red && event.emailedAt === null && (
          <TaEmailWarning
            state={!detail.taEmail || detail.taEmail === "ready" ? "waiting" : detail.taEmail}
            overdue={left === null}
            adopted={event.adoptedProposalId !== null}
          />
        )}

        <section
          className={cx(
            "rounded-card border-2 p-4",
            !open
              ? "border-line bg-surface-muted"
              : red
                ? "border-danger bg-danger-soft"
                : "border-warn bg-warn-soft",
          )}
        >
          <p
            className={cx(
              "text-sm font-bold",
              !open ? "text-ink-muted" : red ? "text-danger" : "text-warn",
            )}
          >
            {open ? (red ? "紅色事件" : "橘色事件") : "已結束"}・{statusText(event)}
          </p>
          <h2 className="mt-1 text-lg font-bold break-words">{task?.title ?? "任務"}</h2>
          <p className="mt-1 text-sm break-words">{reasonText(event.reason)}</p>
          {detail.dispute && (
            <div className="mt-3">
              <DisputeHistory entries={detail.dispute} />
            </div>
          )}
          {left && (
            <p className="mt-3 text-sm">
              <span className="font-bold">{left}</span>
              {!red && <span className="text-ink-muted">・{deadlineLabel(event)}</span>}
            </p>
          )}
        </section>

        {chatHref && (
          <Link href={chatHref} className={buttonClass({ variant: "ghost", block: true })}>
            前往{red ? "事件" : "協調"}聊天室
          </Link>
        )}

        {actError && <Banner tone="danger" title={actError} />}

        <section>
          <SectionLabel>當事人</SectionLabel>
          <ul className="flex flex-wrap gap-3">
            {involved.map((m) => (
              <li key={m.id} className="flex items-center gap-1.5 text-sm">
                <Avatar member={m} size="sm" />
                {m.id === me.id ? "我" : m.displayName}
              </li>
            ))}
          </ul>
        </section>

        {!red && (
          <section>
            <SectionLabel>協調</SectionLabel>
            {coordinator ? (
              <p className="flex items-center gap-1.5 text-sm">
                <Avatar member={coordinator} size="sm" />
                {coordinator.id === me.id ? "由我協調" : `${coordinator.displayName} 正在協調`}
              </p>
            ) : (
              <p className="text-sm text-ink-muted">還沒有人出面協調</p>
            )}
            {can.claim && (
              <Button
                block
                className="mt-3"
                loading={busy === "claim"}
                disabled={busy !== null}
                onClick={() => act("claim", run({ action: "claim" }))}
              >
                我來協調
              </Button>
            )}
            <div className="mt-3 space-y-3">
              <EndVote
                detail={detail}
                can={can}
                busy={busy}
                onStart={() => act("start_end", run({ action: "start_end" }))}
                onVote={(choice) => act(`end-${choice}`, run({ action: "vote_end", choice }))}
              />
            </div>
          </section>
        )}

        {event.aiSummary && (
          <section className="rounded-card border border-line p-3">
            <p className="mb-1 flex items-center gap-2 text-sm font-bold">
              協調摘要 <AiLabel mock={MOCK_MODE} />
            </p>
            <p className="text-sm break-words whitespace-pre-line">{event.aiSummary}</p>
          </section>
        )}

        {red && (
          <section>
            <SectionLabel>方案</SectionLabel>
            {event.aiProposals.length === 0 ? (
              <p className="text-sm text-ink-muted">AI 正在整理方案，好了會出現在這裡。</p>
            ) : (
              <>
                <p className="mb-2 text-sm text-ink-muted">
                  選一個方案，{detail.proposalVote.needed} 人選同一個就採用。
                </p>
                <ul className="space-y-3">
                  {event.aiProposals.map((p, i) => {
                    const text = proposalText(p, i);
                    const votes = detail.proposalVote.counts[p.id] ?? 0;
                    const mine = detail.myProposalVote === p.id;
                    const adopted = event.adoptedProposalId === p.id;
                    return (
                      <li
                        key={p.id}
                        className={cx(
                          "rounded-card border p-3",
                          adopted
                            ? "border-2 border-ok"
                            : mine
                              ? "border-2 border-ink"
                              : "border-line",
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            {text.label && (
                              <p className="text-xs font-bold text-ink-muted">{text.label}</p>
                            )}
                            <p className="font-bold break-words">{text.title}</p>
                          </div>
                          <AiLabel mock={MOCK_MODE} />
                        </div>
                        {text.body && <p className="mt-1 text-sm break-words">{text.body}</p>}
                        {text.points.length > 0 && (
                          <ul className="mt-1 list-disc pl-5 text-sm">
                            {text.points.map((x, j) => (
                              <li key={j}>{x}</li>
                            ))}
                          </ul>
                        )}
                        <ProposalChanges
                          tasks={proposalTasks(p, page.currentTasks)}
                          members={people.members}
                        />
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className="text-sm text-ink-muted">
                            {adopted ? "已採用" : `${votes} 票`}
                            {mine && !adopted && "・我選這個"}
                          </span>
                          {can.voteProposal && !mine && (
                            <Button
                              size="sm"
                              variant="ghost"
                              loading={busy === `p-${p.id}`}
                              disabled={busy !== null}
                              onClick={() =>
                                act(
                                  `p-${p.id}`,
                                  run({
                                    action: "vote_proposal",
                                    choice: p.id,
                                    version: event.proposalVersion,
                                  }),
                                )
                              }
                            >
                              選這個
                            </Button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
            {event.adoptedProposalId && !event.adoptedDraftId && open && (
              <p className="mt-3 text-sm text-ink-muted">已選出方案，正在整理成新的分工草稿。</p>
            )}
            {detail.canSubmit && task?.milestoneId && (
              <Link
                href={`${base}/milestones/${encodeURIComponent(task.milestoneId)}/division/edit`}
                className={cx(buttonClass({ block: true }), "mt-3")}
              >
                看採用方案的分工草稿
              </Link>
            )}
            {(can.startEnd || detail.endVote) && (
              <div className="mt-4 space-y-3">
                <p className="text-sm text-ink-muted">
                  不需要改分工、大家已經自己談好了，也可以投票直接結束這個事件。
                </p>
                <EndVote
                  detail={detail}
                  can={can}
                  busy={busy}
                  onStart={() => act("start_end", run({ action: "start_end" }))}
                  onVote={(choice) => act(`end-${choice}`, run({ action: "vote_end", choice }))}
                />
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

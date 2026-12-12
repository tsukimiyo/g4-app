"use client";

// 聊天室「整理成分工草稿」：標題列的按鈕、往下拉的全組共用草稿、Milestone 選單、聊天室裡的標記。
// 設計：Chat room prototype canvas「Version 2: draft button, pull-down draft, separate commit」。
// owner：E（Week 3 聊天室 agent）
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AiLabel } from "@/components/ui/AiLabel";
import { Banner, Button, cx } from "@/components/ui";
import { shiftIso } from "@/components/time-machine/display-time";
import { projectNow } from "@/components/time-machine/project-clock";
import { timeLabel } from "@/lib/format-time";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import { MOCK_MODE } from "@/lib/mock-mode";
import { todayInTaipei } from "@/lib/time";
import {
  INTEGRATING_MAX_MS,
  loadChatDraftHistory,
  loadChatDraftState,
  loadOpenDraftTasks,
  type ChatDraftState,
} from "./chat-draft-data";
import {
  afterDraftChange,
  laterOf,
  markerIndex,
  newMessageCount,
  removedTasks,
  taskKind,
  type ActiveTask,
} from "./chat-draft-model";
import { ChatDraftSession } from "./ChatDraftSession";

export type ChatMarker = {
  index: number;
  tone: "draft" | "submitted";
  text: string;
  href?: string;
};

const NO_TASKS: ActiveTask[] = [];

/** 重新讀取的範圍：草稿內容（1 個查詢）＜ 整理紀錄（3 個）＜ 全部（11 個） */
const DRAFT = 1;
const HISTORY = 2;
const ALL = 3;

const milestoneHref = (pid: string, mid: string) =>
  `/p/${encodeURIComponent(pid)}/milestones/${encodeURIComponent(mid)}`;

export function useChatDraft({
  pid,
  cid,
  channelMilestoneId,
  messages,
  shift,
}: {
  pid: string;
  cid: string;
  /** 這間是哪個 Milestone 的討論聊天室；一般聊天室 null */
  channelMilestoneId: string | null;
  messages: readonly { createdAt: string }[];
  shift: number;
}): { button: ReactNode; area: ReactNode; markers: ChatMarker[] } {
  const [data, setData] = useState<ChatDraftState | null>(null);
  const [loadError, setLoadError] = useState("");
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [sessionMid, setSessionMid] = useState<string | null>(null);
  const [wantGenerate, setWantGenerate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [message, setMessage] = useState<{ tone: "info" | "danger"; text: string } | null>(null);
  const [submitted, setSubmitted] = useState<{ draftId: string; mid: string } | null>(null);

  // 重新讀取分三種大小，只讀這次變動需要的；同時來好幾個通知時合併成一次，讀最大的那種
  const wanted = useRef(0);
  const draftMid = useRef<string | null>(null);
  const loading = useRef(false);
  const latest = useRef<ChatDraftState | null>(null);
  const load = useCallback(
    async (level: number, mid?: string | null) => {
      if (MOCK_MODE) return;
      wanted.current = Math.max(wanted.current, level);
      if (mid) draftMid.current = mid;
      if (loading.current) return;
      loading.current = true;
      const show = (next: ChatDraftState) => {
        latest.current = next;
        setData(next);
      };
      try {
        await Promise.resolve(); // 同一時間的其他通知先排進來
        while (wanted.current > 0) {
          const now = wanted.current;
          wanted.current = 0;
          const old = latest.current;
          if (!old || now === ALL) {
            show(await loadChatDraftState(pid, cid, todayInTaipei(projectNow(shift))));
          } else if (now === HISTORY) {
            show({ ...old, ...(await loadChatDraftHistory(cid)) });
          } else if (draftMid.current) {
            const target = draftMid.current;
            const draft = await loadOpenDraftTasks(target);
            const pending = old.pending?.milestoneId === target ? old.pending : null;
            const next = afterDraftChange(pending?.id ?? null, draft);
            if (next === "tasks" && pending && draft)
              show({ ...old, pending: { ...pending, tasks: draft.tasks } });
            else if (next !== "none")
              wanted.current = Math.max(wanted.current, next === "all" ? ALL : HISTORY);
          }
        }
        setLoadError("");
      } catch (cause) {
        wanted.current = 0;
        setLoadError(cause instanceof Error ? cause.message : "無法讀取分工草稿。");
      } finally {
        loading.current = false;
      }
    },
    [pid, cid, shift],
  );
  const reload = useCallback(() => void load(ALL), [load]);
  useEffect(() => {
    void Promise.resolve().then(reload);
  }, [reload]);

  // 只聽這份草稿的 Milestone：別的 Milestone 有人存檔時不用重讀
  const liveMid = sessionMid ?? data?.pending?.milestoneId ?? channelMilestoneId;
  const ofMilestone = `milestone_id=eq.${liveMid}`;
  useLiveRefresh(
    [{ table: "transcript_imports", filter: `channel_id=eq.${cid}` }],
    () => void load(HISTORY),
    { enabled: !MOCK_MODE },
  );
  useLiveRefresh(
    [{ table: "division_drafts", filter: ofMilestone }],
    () => void load(DRAFT, liveMid),
    { enabled: !MOCK_MODE && liveMid !== null },
  );
  useLiveRefresh([{ table: "tasks", filter: ofMilestone }], reload, {
    enabled: !MOCK_MODE && liveMid !== null,
  });

  // 別人（或自己的另一個分頁）正在用 AI 整理。中斷時狀態不會更新，所以過一陣子再讀一次
  const integrating = data?.integrating ?? null;
  const integratingName =
    integrating && !busy
      ? (data?.members.find((m) => m.id === integrating.memberId)?.displayName ?? "其他組員")
      : null;
  useEffect(() => {
    if (!integrating) return;
    const timer = setTimeout(reload, INTEGRATING_MAX_MS);
    return () => clearTimeout(timer);
  }, [integrating, reload]);

  const pending = data?.pending ?? null;
  const since = laterOf(pending?.until ?? null, data?.submitted?.until ?? null);
  const newCount = newMessageCount(messages, since);
  const hasDraft = pending !== null;
  const activeMid = sessionMid ?? pending?.milestoneId ?? null;
  const milestone = data?.milestones.find((m) => m.id === activeMid) ?? null;
  const nameOf = (mid: string) => data?.milestones.find((m) => m.id === mid)?.name ?? "Milestone";
  const timeOf = (iso: string) => timeLabel(shiftIso(iso, shift), projectNow(shift));

  // 草稿摘要：這次的變動幾項、幾項還沒負責人（從伺服器上的草稿算，收起時也看得到）
  const pendingActive = pending ? (data?.activeByMilestone.get(pending.milestoneId) ?? []) : [];
  const activeById = new Map(pendingActive.map((t) => [t.id, t]));
  const changed = pending ? pending.tasks.filter((t) => taskKind(t, activeById)) : [];
  const changeCount =
    changed.length + (pending ? removedTasks(pending.tasks, pendingActive).length : 0);
  const missingOwner = changed.filter((t) => t.assignees.length === 0).length;

  function startGenerate(mid: string) {
    setMessage(null);
    setSubmitted(null);
    setSessionMid(mid);
    setOpen(true);
    setWantGenerate(true);
  }

  function generate() {
    if (!data || working) return;
    if (!data.allowAi) {
      setMessage({
        tone: "info",
        text: "這個聊天室沒有開啟 AI 讀取聊天紀錄，可以在聊天室設定裡開啟。",
      });
      return;
    }
    // 之後按「更新草稿」都用同一個 Milestone
    if (pending) startGenerate(pending.milestoneId);
    else {
      setOpen(false);
      setPicking(true);
      reload(); // 其他 Milestone 的任務平常不會即時更新，選之前讀一次最新的
    }
  }

  function collapse() {
    if (busy && !wantGenerate) return; // 整理到一半不要收起，免得看不到結果
    if (unsaved && !window.confirm("還有修改沒存到，確定收起？")) return;
    setOpen(false);
    setWantGenerate(false);
  }

  function toggle() {
    if (open) collapse();
    else {
      setPicking(false);
      setOpen(true);
    }
  }

  const onGenerateStart = useCallback(() => setWantGenerate(false), []);
  const onGenerateEnd = useCallback((text: string | null) => {
    setMessage(text ? { tone: "info", text } : null);
  }, []);

  const onClosed = useCallback(() => {
    setOpen(false);
    setSessionMid(null);
    setWantGenerate(false);
    setMessage({ tone: "info", text: "這份草稿剛剛由其他組員提交了。" });
    reload();
  }, [reload]);

  const working = busy || integratingName !== null;
  const label = working ? "整理中…" : hasDraft ? "更新草稿" : "整理成分工草稿";
  // 等別人放開編輯權時（open 且還沒開始整理）也不能再按
  const disabled = MOCK_MODE || !data || working || (open && wantGenerate) || newCount === 0;
  const button = (
    <button
      type="button"
      onClick={generate}
      disabled={disabled}
      title={MOCK_MODE ? "Mock 模式不能整理成分工" : undefined}
      className="relative h-9 flex-none cursor-pointer rounded-lg bg-brand px-3 text-[13px] text-brand-ink disabled:cursor-default disabled:opacity-45"
    >
      {label}
      {hasDraft && newCount > 0 && !working && (
        <span
          aria-label={`${newCount} 則新訊息還沒整理`}
          className="absolute -top-1.5 -right-1.5 min-w-5 rounded-full bg-danger px-1 text-[11px] leading-5 font-bold text-white"
        >
          {newCount}
        </span>
      )}
    </button>
  );

  const pickable = data
    ? [...data.milestones].sort(
        (a, b) => Number(b.id === channelMilestoneId) - Number(a.id === channelMilestoneId),
      )
    : [];

  const area = (
    <>
      {loadError && <Banner tone="danger" title={loadError} className="mx-4 my-2" />}
      {(hasDraft || open) && milestone && (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          className={cx(
            "flex w-full items-center gap-2 border-b border-line px-4 py-2.5 text-left text-[13px]",
            "bg-info-soft",
          )}
        >
          <span className="min-w-0 flex-1">
            {pending && pending.milestoneId === milestone.id
              ? `全組共用草稿 → ${milestone.name}・${changeCount} 項・整理到 ${timeOf(pending.until)}` +
                (missingOwner ? `・${missingOwner} 項待選負責人` : "")
              : `「${milestone.name}」的分工草稿`}
          </span>
          <span aria-hidden="true" className="text-xs">
            {open ? "收起 ▴" : "展開 ▾"}
          </span>
        </button>
      )}
      {picking && data && (
        <section
          aria-label="選擇 Milestone"
          className="relative z-10 flex flex-col gap-2.5 border-b border-line bg-surface-muted px-4 pt-3.5 pb-4 shadow-lg"
        >
          <p className="text-[15px] font-bold">這份草稿要套用到哪個 Milestone？</p>
          <p className="text-xs text-ink-muted">
            選好才會開始整理。之後按「更新草稿」都會用同一個 Milestone。
          </p>
          {pickable.length === 0 && (
            <p className="text-sm text-ink-muted">還沒有 Milestone，請先到 Milestone 頁新增。</p>
          )}
          {pickable.map((m) => (
            <button
              key={m.id}
              type="button"
              disabled={m.ended}
              onClick={() => {
                setPicking(false);
                startGenerate(m.id);
              }}
              className="flex min-h-12 items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-left disabled:opacity-45"
            >
              <span className="text-sm font-bold">
                {m.name}
                {m.id === channelMilestoneId && (
                  <span className="ml-2 text-xs font-normal text-info">這間聊天室的 Milestone</span>
                )}
              </span>
              <span className="text-xs text-ink-muted">
                {m.startDate.slice(5).replace("-", "/")} – {m.endDate.slice(5).replace("-", "/")}
                {m.ended && "・已結束"}
              </span>
            </button>
          ))}
          <Button variant="ghost" onClick={() => setPicking(false)}>
            取消
          </Button>
        </section>
      )}
      {open && milestone && data && (
        <section
          aria-label="分工草稿"
          className="relative z-10 max-h-[70dvh] space-y-3 overflow-y-auto border-b border-line bg-surface-muted px-4 pt-3 pb-4 shadow-lg"
        >
          <div className="flex flex-wrap items-center gap-2">
            <AiLabel />
            <span className="text-xs text-ink-muted">
              AI 讀上次送出分工後的聊天訊息整理；組員改過的欄位，按「更新草稿」也不會被蓋掉
            </span>
          </div>
          <ChatDraftSession
            key={milestone.id}
            pid={pid}
            cid={cid}
            milestone={milestone}
            members={data.members}
            meId={data.meId}
            integratingName={integrating?.milestoneId === milestone.id ? integratingName : null}
            active={data.activeByMilestone.get(milestone.id) ?? NO_TASKS}
            wantGenerate={wantGenerate}
            onGenerateStart={onGenerateStart}
            onGenerateEnd={onGenerateEnd}
            onBusyChange={setBusy}
            onUnsavedChange={setUnsaved}
            onSubmitted={(draftId) => {
              setOpen(false);
              setSessionMid(null);
              setSubmitted({ draftId, mid: milestone.id });
              reload();
            }}
            onClosed={onClosed}
            onCollapse={collapse}
          />
        </section>
      )}
      {message && (
        <div className="mx-4 mt-2 flex items-start gap-2">
          <Banner tone={message.tone} title={message.text} className="flex-1" />
          <button
            type="button"
            aria-label="關閉提示"
            onClick={() => setMessage(null)}
            className="p-1 text-ink-muted"
          >
            ×
          </button>
        </div>
      )}
      {submitted && (
        <div className="mx-4 mt-2 space-y-1 rounded-xl bg-ok-soft px-3 py-2 text-sm">
          <p>已提交到「{nameOf(submitted.mid)}」。新任務要先設定回報頻率，組員才能回報。</p>
          <div className="flex gap-3 text-xs">
            <Link
              href={`${milestoneHref(pid, submitted.mid)}/division/frequency?draftId=${encodeURIComponent(submitted.draftId)}`}
              className="font-medium underline"
            >
              設定回報頻率 ›
            </Link>
            <button type="button" className="text-ink-muted" onClick={() => setSubmitted(null)}>
              關閉
            </button>
          </div>
        </div>
      )}
    </>
  );

  const markers: ChatMarker[] = [];
  if (data?.submitted) {
    markers.push({
      index: markerIndex(messages, data.submitted.until),
      tone: "submitted",
      text: `分工已提交到「${nameOf(data.submitted.milestoneId)}」`,
      href: milestoneHref(pid, data.submitted.milestoneId),
    });
  }
  if (pending) {
    markers.push({
      index: markerIndex(messages, pending.until),
      tone: "draft",
      text: `草稿整理到這裡（${changeCount} 項）`,
    });
  }

  return { button, area, markers: markers.filter((m) => m.index >= 0) };
}

/** 聊天室訊息之間的標記：藍線＝草稿整理到這裡；綠底＝分工已提交 */
export function ChatMarkerRow({ marker }: { marker: ChatMarker }) {
  if (marker.tone === "submitted")
    return (
      <li className="mx-auto max-w-[90%] rounded-xl bg-ok-soft px-3 py-2 text-center text-xs leading-relaxed">
        {marker.text}
        {marker.href && (
          <>
            <br />
            <Link href={marker.href} className="underline">
              查看分工表 ›
            </Link>
          </>
        )}
      </li>
    );
  return (
    <li className="flex items-center gap-2 text-[11px] text-info">
      <span className="h-px flex-1 bg-info" />
      <span>{marker.text}</span>
      <span className="h-px flex-1 bg-info" />
    </li>
  );
}

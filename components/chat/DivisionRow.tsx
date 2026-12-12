"use client";

// 聊天室上方「整理成分工」那一列：誰正在分工、有沒有草稿、上次送出後的新訊息（D 的 API）。owner：B
// Milestone 的「討論分工」聊天室直接用那個 Milestone；其他聊天室先選要套用到哪個 Milestone
// （spec-changes #44：每個聊天室都能整理成分工），選過的記在這台裝置，下次沿用。
import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { todayInTaipei } from "@/lib/time";
import { Button, buttonClass } from "@/components/ui";
import { getJson } from "@/lib/api-client";
import { ChatDivisionStatus } from "@/lib/schemas/week2-imports";
import { loadMilestoneOptions, type MilestoneOption } from "./chat-data";
import { divisionBar } from "./division-status";

const POLL_MS = 30_000;
const PICK_KEY = (cid: string) => `g4-app:chat-division-milestone:${cid}`;
const PICK_EVENT = "g4-app:chat-division-milestone";

function subscribePick(onChange: () => void) {
  window.addEventListener(PICK_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(PICK_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function savePick(cid: string, milestoneId: string) {
  localStorage.setItem(PICK_KEY(cid), milestoneId);
  window.dispatchEvent(new Event(PICK_EVENT));
}

const shortDate = (d: string) => {
  const [, m, day] = d.split("-");
  return `${Number(m)}/${Number(day)}`;
};

export function DivisionRow({
  pid,
  cid,
  milestoneId,
  lastMessageAt,
}: {
  pid: string;
  cid: string;
  /** 討論分工聊天室所屬的 Milestone；一般聊天室 = null（要先選） */
  milestoneId: string | null;
  /** 有新訊息時重新讀一次 */
  lastMessageAt: string | undefined;
}) {
  const [status, setStatus] = useState<ChatDivisionStatus | null>(null);
  const [asking, setAsking] = useState(false);
  const [picking, setPicking] = useState(false);
  const [options, setOptions] = useState<MilestoneOption[] | null>(null);
  const [optionsError, setOptionsError] = useState(false);
  const saved = useSyncExternalStore(
    subscribePick,
    () => localStorage.getItem(PICK_KEY(cid)),
    () => null,
  );
  const fixed = milestoneId !== null;
  const mid = milestoneId ?? saved;

  // 一般聊天室要顯示選到的 Milestone 名稱，也要給選單用
  useEffect(() => {
    if (fixed) return;
    let alive = true;
    loadMilestoneOptions(pid).then(
      (list) => alive && setOptions(list),
      () => alive && setOptionsError(true),
    );
    return () => {
      alive = false;
    };
  }, [pid, fixed]);

  const load = useCallback(() => {
    if (!mid) return;
    const query = fixed ? "" : `?milestoneId=${encodeURIComponent(mid)}`;
    getJson<unknown>(
      `/api/projects/${encodeURIComponent(pid)}/channels/${encodeURIComponent(cid)}/division${query}`,
    ).then(
      (body) => {
        const parsed = ChatDivisionStatus.safeParse(body);
        setStatus(parsed.success ? parsed.data : null);
      },
      () => setStatus(null), // 讀不到就照舊讓人按，不擋分工
    );
  }, [pid, cid, mid, fixed]);

  useEffect(() => {
    load();
    const timer = window.setInterval(load, POLL_MS);
    window.addEventListener("focus", load);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, [load, lastMessageAt]);

  const today = todayInTaipei();
  const picked = options?.find((m) => m.id === mid) ?? null;

  if (!mid || picking) {
    return (
      <div className="border-b border-line bg-surface-muted px-4 py-2">
        <div className="flex items-center justify-between gap-3">
          <span className="min-w-0 text-sm text-ink-muted">討論完了嗎？</span>
          {!picking && (
            <Button variant="ghost" size="sm" onClick={() => setPicking(true)}>
              整理成分工 ›
            </Button>
          )}
        </div>
        {picking && (
          <div className="mt-2 rounded-card border border-line bg-surface p-3">
            <p className="text-sm font-bold">要整理到哪個 Milestone？</p>
            {optionsError ? (
              <p className="mt-2 text-sm text-danger">讀不到 Milestone，請稍後再試</p>
            ) : !options ? (
              <p role="status" className="mt-2 text-sm text-ink-muted">
                讀取中…
              </p>
            ) : options.length === 0 ? (
              <p className="mt-2 text-sm text-ink-muted">這個專題還沒有 Milestone</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {options.map((m) => (
                  <li key={m.id}>
                    <button
                      type="button"
                      onClick={() => {
                        savePick(cid, m.id);
                        setStatus(null);
                        setAsking(false);
                        setPicking(false);
                      }}
                      className="flex min-h-11 w-full items-center justify-between gap-2 rounded-card border border-line px-3 text-left"
                    >
                      <span className="min-w-0 font-bold break-words">{m.name}</span>
                      <span className="shrink-0 text-xs text-ink-muted">
                        {shortDate(m.startDate)}–{shortDate(m.endDate)}
                        {m.endDate < today && "・已結束"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <Button
              variant="ghost"
              size="sm"
              block
              className="mt-2"
              onClick={() => setPicking(false)}
            >
              取消
            </Button>
          </div>
        )}
      </div>
    );
  }

  const bar = divisionBar(status);
  const divisionPath = `/p/${encodeURIComponent(pid)}/milestones/${encodeURIComponent(mid)}/division/edit`;
  const fresh = `${divisionPath}?mode=add&channelId=${encodeURIComponent(cid)}`;
  const action = buttonClass({ variant: "ghost", size: "sm" });

  return (
    <div className="border-b border-line bg-surface-muted px-4 py-2">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 text-sm text-ink-muted">
          {!fixed && (
            <button
              type="button"
              onClick={() => setPicking(true)}
              className="mr-1 font-bold text-ink underline"
            >
              {picked?.name ?? "Milestone"}
            </button>
          )}
          {bar.note}
        </span>
        {bar.disabled ? (
          <Button variant="ghost" size="sm" disabled>
            整理成分工 ›
          </Button>
        ) : bar.askDraft ? (
          <Button variant="ghost" size="sm" onClick={() => setAsking((v) => !v)}>
            整理成分工 ›
          </Button>
        ) : (
          <Link href={fresh} className={action}>
            整理成分工 ›
          </Link>
        )}
      </div>
      {asking && bar.askDraft && !bar.disabled && (
        <div className="mt-2 rounded-card border border-line bg-surface p-3">
          <p className="text-sm">
            {status?.openDraft?.fromThisChat
              ? "已經有一份從這個聊天室整理的草稿。"
              : "已經有一份還沒送出的分工草稿。"}
          </p>
          <div className="mt-2 flex gap-2">
            <Link href={divisionPath} className={buttonClass({ size: "sm", block: true })}>
              去看草稿
            </Link>
            <Link
              href={fresh}
              className={buttonClass({ variant: "ghost", size: "sm", block: true })}
            >
              全部重新整理
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

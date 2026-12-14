"use client";
// owner: A | Week 2 progress report, based on the accepted Prototype.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Avatar,
  Banner,
  Button,
  Card,
  Field,
  ProgressChip,
  PROGRESS_LEVELS,
  Textarea,
  progressLevel,
} from "@/components/ui";
import { loadReport, submitReport, type ReportData } from "./report-data";
import {
  personalHref,
  reportHref,
  REPORT_STEPS,
  reportStepIndex,
  requiresReportNote,
  reportTitle,
} from "./report-model";
import { frequencyHref } from "@/components/dashboard/dashboard-model";
import { isMilestoneDemo } from "@/components/milestone/milestone-data";
import { AiQuestionLabel } from "@/components/review/AiQuestionLabel";

import { HelpRequestForm } from "@/components/help/HelpRequestForm";
import { loadHelp, hasHelpRequest } from "@/components/help/help-data";
import { useProjectReadRefresh } from "@/components/milestone/use-project-read-refresh";
import { readMockHelp, mockHelpOutcome } from "@/components/help/mock-help";

export function ProgressReport({
  pid,
  taskId,
  memberId,
  kind,
  reviewId = "",
  openHelp = false,
}: {
  pid: string;
  taskId: string;
  memberId: string;
  kind: string;
  reviewId?: string;
  /** ?help=1：直接打開「我需要幫忙」（被質疑頁的按鈕連過來） */
  openHelp?: boolean;
}) {
  const router = useRouter();
  const [data, setData] = useState<ReportData | null>(null);
  const [progress, setProgress] = useState(0);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [helpOpen, setHelpOpen] = useState(openHelp);
  const [helpSent, setHelpSent] = useState(false);
  const [helpReadyFor, setHelpReadyFor] = useState("");
  const [helpError, setHelpError] = useState("");
  const [helpVersion, setHelpVersion] = useState(0);
  useProjectReadRefresh(pid, "help", () => setHelpVersion((v) => v + 1), !isMilestoneDemo(pid));
  const busy = useRef(false);
  const attempt = useRef<{ payload: string; id: string } | null>(null);
  const back = personalHref(pid, memberId);
  useEffect(() => {
    let cancelled = false;
    void loadReport(pid, taskId, memberId, kind, reviewId)
      .then((result) => {
        if (!cancelled) {
          reportStepIndex(result.task.progress);
          setProgress(result.task.progress);
          setData(result);
          setHelpSent(
            isMilestoneDemo(pid) &&
              readMockHelp().some(
                (r) =>
                  r.taskId === result.task.id &&
                  (r.requesterId === result.member.id || mockHelpOutcome(r).kind === "waiting"),
              ),
          );
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "讀取失敗。");
      });
    return () => {
      cancelled = true;
    };
  }, [pid, taskId, memberId, kind, reviewId]);
  useEffect(() => {
    if (isMilestoneDemo(pid) || !data) return;
    let cancelled = false;
    void loadHelp(pid)
      .then((help) => {
        if (!cancelled) {
          setHelpSent(hasHelpRequest(help, data.task.id));
          setHelpReadyFor(`${pid}:${data.task.id}`);
          setHelpError("");
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setHelpReadyFor("");
          setHelpError(err instanceof Error ? err.message : "無法讀取求助狀態");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [pid, data, helpVersion]);
  // 12/9：不分例行／自由回報，每次回報都算進目前這一期
  const noteRequired = !!data && requiresReportNote(data.task, Boolean(data.previous));
  // 被質疑頁按「我需要幫忙」，但任務回報過完工：先重新回報實際進度，送出後接著填求助
  const helpNext = openHelp && !!data?.previous && data.task.progress === 100;
  async function submit() {
    if (!data || busy.current || (noteRequired && !note.trim())) return;
    busy.current = true;
    setSaving(true);
    setError("");
    const payload = JSON.stringify([progress, note.trim(), data.kind]);
    if (attempt.current?.payload !== payload)
      attempt.current = { payload, id: crypto.randomUUID() };
    try {
      await submitReport(pid, data, progress, note, attempt.current.id);
      router.replace(
        helpNext && progress < 100 ? `${reportHref(pid, data.task.id, memberId)}&help=1` : back,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "回報失敗，請重試。");
      busy.current = false;
      setSaving(false);
    }
  }
  const needsFrequency =
    !!data && !data.previous && data.task.reportEveryDays === null && !isMilestoneDemo(pid);
  const demoHelp = isMilestoneDemo(pid);
  // ?help=1 連過來的也要等求助狀態讀完；已經求助過、已完工就停在回報頁（按鈕會顯示「已送出求助」）
  const helpAllowed =
    !!data &&
    (demoHelp || helpReadyFor === `${pid}:${data.task.id}`) &&
    !helpSent &&
    data.task.progress < 100;
  if (helpOpen && data && (!openHelp || helpAllowed)) {
    return (
      <HelpRequestForm
        pid={pid}
        data={data}
        onBack={() => setHelpOpen(false)}
        onSent={() => {
          setHelpSent(true);
          router.replace(personalHref(pid, data.member.id));
        }}
      />
    );
  }
  return (
    <main className="mx-auto min-h-dvh w-full max-w-[480px] bg-surface text-ink">
      <header className="flex items-center gap-3 border-b border-line px-5 py-4">
        <Link href={back} aria-label="返回個人頁面" className="text-2xl leading-none">
          ‹
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold">
            {data ? reportTitle(data.task, Boolean(data.previous)) : "回報進度"}
          </h1>
          {data && (
            <p className="break-words text-sm text-ink-muted">
              {data.task.title} ｜ 截止 {Number(data.task.deadline.slice(5, 7))}/
              {Number(data.task.deadline.slice(8, 10))}
            </p>
          )}
        </div>
        {data && <Avatar member={data.member} size="lg" labelled />}
      </header>
      <div className="space-y-3 px-5 py-4">
        {error && (
          <Banner tone="danger" title="無法完成回報">
            {error}
          </Banner>
        )}
        {!data ? (
          !error && (
            <p role="status" className="text-sm text-ink-muted">
              讀取中…
            </p>
          )
        ) : (
          <>
            {data.previous && (
              <div className="flex items-start gap-2">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand font-bold text-brand-ink">
                  A
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-sm font-bold">Agent</p>
                  <Card className="space-y-2">
                    <AiQuestionLabel mock={isMilestoneDemo(pid)} />
                    <p className="break-words text-sm">{data.previous.question}</p>
                    <p className="text-xs text-ink-muted">請針對疑問重新回報。</p>
                  </Card>
                </div>
              </div>
            )}
            {needsFrequency && data.task.milestoneId && (
              // 12/8 決議：還沒設定回報頻率的任務不能回報（伺服器也會擋）
              <Banner tone="info" title="請先設定回報頻率">
                <Link className="underline" href={frequencyHref(pid, data.task.milestoneId)}>
                  前往我的回報頻率
                </Link>
                ，設定後就能回報。
              </Banner>
            )}
            {helpNext && (
              <Banner tone="info" title="先更新進度，再求助">
                這項任務回報過完工。請改成實際進度並說明，送出後就會接著填求助內容。
              </Banner>
            )}
            <Card className="space-y-3 p-4">
              <p className="text-sm text-ink-muted">目前進度（自己選）</p>
              <ProgressChip value={progress} size="lg" />
              <input
                aria-label="目前進度"
                aria-valuetext={progressLevel(progress).label}
                type="range"
                min={0}
                max={6}
                step={1}
                value={reportStepIndex(progress)}
                disabled={saving}
                onChange={(event) => setProgress(REPORT_STEPS[Number(event.target.value)]!)}
                style={{
                  color: `var(--color-progress-${progress})`,
                  background: `linear-gradient(to right, currentColor ${(reportStepIndex(progress) / 6) * 100}%, var(--color-brand) ${(reportStepIndex(progress) / 6) * 100}%)`,
                }}
                className="h-2 w-full cursor-pointer appearance-none rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand disabled:cursor-not-allowed [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-current [&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-current"
              />
              <div className="flex justify-between" aria-label="七階段進度">
                {PROGRESS_LEVELS.map((level) => (
                  <button
                    key={level.value}
                    type="button"
                    disabled={saving}
                    aria-label={level.label}
                    aria-pressed={progress === level.value}
                    onClick={() => setProgress(level.value)}
                    className="grid size-7 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-brand"
                  >
                    <span
                      className={`size-3 rounded-full ${level.className} ${progress === level.value ? "ring-2 ring-brand ring-offset-2" : ""}`}
                    />
                  </button>
                ))}
              </div>
              <div className="flex justify-between text-xs text-ink-muted">
                <span>未開工</span>
                <span>完工</span>
              </div>
            </Card>
            <Field
              label={
                data.previous
                  ? (
                    <>重新回報說明<span className="text-danger">（必填）</span></>
                  ) : noteRequired ? (
                    <>近況說明<span className="text-danger">（必填）</span></>
                  ) : "一句近況（選填）"
              }
              htmlFor="report-note"
            >
              <Textarea
                id="report-note"
                rows={2}
                maxLength={500}
                required={noteRequired}
                value={note}
                disabled={saving}
                onChange={(event) => setNote(event.target.value)}
                placeholder={
                  !data.previous && (data.task.deadlineCheck || data.task.noteRequired)
                    ? "還差哪些？來得及嗎？"
                    : "目前完成了什麼？"
                }
              />
            </Field>
            <p className="text-xs text-ink-muted">進度會公開給全組看。</p>
            <Button
              block
              loading={saving}
              disabled={needsFrequency || (noteRequired && !note.trim())}
              onClick={() => void submit()}
              className="min-h-11"
            >
              {helpNext && progress < 100 ? "送出，接著求助" : "送出回報"}
            </Button>
            {helpError && (
              <Banner tone="danger" title="無法讀取求助狀態">
                {helpError}{" "}
                <button
                  type="button"
                  className="underline"
                  onClick={() => setHelpVersion((v) => v + 1)}
                >
                  重試
                </button>
              </Banner>
            )}
            <button
              type="button"
              hidden={helpNext}
              disabled={
                (!demoHelp && helpReadyFor !== `${pid}:${data.task.id}`) ||
                saving ||
                helpSent ||
                data.task.progress === 100
              }
              onClick={() => setHelpOpen(true)}
              className="min-h-11 w-full cursor-pointer rounded-lg bg-violet-700 px-3 py-2 text-sm font-bold text-white disabled:cursor-default disabled:opacity-70"
            >
              {helpSent ? "已送出求助" : "我需要協助"}
            </button>
          </>
        )}
      </div>
    </main>
  );
}

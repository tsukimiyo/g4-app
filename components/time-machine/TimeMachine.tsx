"use client";

// owner: D | 「其他」頁的時光機（只有測試專題會出現）。只能往前，不能倒轉。
import { useState } from "react";
import { Banner } from "@/components/ui";
import { postJson } from "@/lib/api-client";
import { TIME_TRAVEL_STEPS, TimeTravelResult, shiftLabel } from "@/lib/schemas/week2-time-machine";
import { clockLabel, projectNow, useMinuteClock } from "./project-clock";
import { TIME_TRAVEL_EVENT, useTestProject } from "./use-test-project";

export function TimeMachine({ pid }: { pid: string }) {
  const state = useTestProject(pid);
  const now = useMinuteClock();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const [error, setError] = useState("");
  if (!state?.isTest) return null;

  async function travel(minutes: number, label: string) {
    setBusy(true);
    setDone("");
    setError("");
    try {
      const result = TimeTravelResult.parse(
        await postJson(`/api/projects/${encodeURIComponent(pid)}/time-travel`, { minutes }),
      );
      const r = result.reminders;
      const sent = [
        r.reportReminders && `${r.reportReminders} 則回報提醒`,
        r.recheckMissed + r.reportMissed + r.deadlineMissed &&
          `${r.recheckMissed + r.reportMissed + r.deadlineMissed} 則需要協調`,
        r.reviewJobs && `${r.reviewJobs} 份檢查分配`,
      ].filter(Boolean);
      setDone(
        `${label.replace("＋", "快轉 ")}完成。${sent.length ? `發出 ${sent.join("、")}。` : ""}${
          result.shiftedDays ? `截止日等日期往前移 ${result.shiftedDays} 天。` : ""
        }`,
      );
      window.dispatchEvent(new Event(TIME_TRAVEL_EVENT));
    } catch (e) {
      setError(e instanceof Error ? e.message : "快轉失敗，請再試一次");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="time-machine" aria-label="時光機" className="mt-6 scroll-mt-4">
      <h2 className="mb-2 text-sm font-bold">時光機（測試專題）</h2>
      <div className="space-y-3 rounded-card border-2 border-info bg-info-soft p-3">
        <div>
          <p className="text-xs text-ink-muted">專題裡現在是</p>
          <p className="text-lg font-bold">{clockLabel(projectNow(state.timeShiftMinutes, now))}</p>
          <p className="text-xs text-ink-muted">
            實際時間 {clockLabel(now)}・已快轉 {shiftLabel(state.timeShiftMinutes)}
          </p>
        </div>
        <p className="text-xs text-ink-muted">
          按下去就像真的過了那麼久：回報會逾期、提醒會發出、需要協調會倒數。只能往前，不能倒轉；想重來請建立新的測試專題。截止日以天計，累計每滿
          24 小時往前一天。
        </p>
        <div className="grid grid-cols-3 gap-2">
          {TIME_TRAVEL_STEPS.map((step) => (
            <button
              key={step.minutes}
              type="button"
              disabled={busy}
              onClick={() => void travel(step.minutes, step.label)}
              className="min-h-10 rounded-lg border border-info bg-surface px-2 text-sm font-bold text-info disabled:opacity-50"
            >
              {step.label}
            </button>
          ))}
        </div>
        {done && <Banner tone="ok" title={done} />}
        {error && <Banner tone="danger" title={error} />}
      </div>
    </section>
  );
}

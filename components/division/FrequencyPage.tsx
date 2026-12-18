"use client";

// owner：A（W1）
// STEP 19：正式任務回報頻率設定。
// 共同負責任務採 Last Write Wins。
// 支援預設頻率及自訂回報間隔。
// 12/13（D，組上回饋）：回報時間一律 23:59（回報日當天回報就好），不能自己設定；
// 分工生效時已先套用建議頻率，生效後 24 小時內可以改，顯示剩餘時間，之後鎖住。

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useProjectReadRefresh } from "@/components/milestone/use-project-read-refresh";

import { Avatar } from "@/components/ui/Avatar";
import { Banner } from "@/components/ui/Banner";
import { Button, buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Tag } from "@/components/ui/Tag";
import { cx } from "@/components/ui/cx";

import {
  canEditFrequency,
  formatFrequency,
  getSuggestedFrequency,
  FrequencyError,
  loadDemoFrequencyData,
  loadFrequencyData,
  loadMockMilestoneFrequencyData,
  saveDemoTaskFrequency,
  saveTaskFrequency,
  type FrequencyData,
  type FrequencyTask,
} from "@/components/division/frequency";

import {
  expireMockWeek2FrequencyWindows,
  loadMockWeek2Active,
  saveMockWeek2Frequency,
} from "./week2-mock-division";
import { formatFrequencyRemaining, frequencyWindowLocked } from "./frequency-window";
import { todayInTaipei } from "@/lib/time";

import { DEFAULT_REPORT_TIME, FREQUENCY_PRESETS } from "@/lib/rules/suggest-frequency";

import { FrequencyInput } from "@/lib/schemas/api";

// ======================================================
// 頁面預設選項
// ======================================================

const PAGE_PRESETS = FREQUENCY_PRESETS;

// ======================================================
// 型別
// ======================================================

type FrequencyPageProps = {
  pid: string;
  draftId?: string;
  mid?: string;
};

type FrequencyMode = "none" | "1" | "3" | "7" | "custom";

type FrequencySelection = {
  mode: FrequencyMode;
  days: string;
  time: string;
};

type FrequencySelections = Record<string, FrequencySelection>;

type TaskCardProps = {
  task: FrequencyTask;
  data: FrequencyData;
  selection: FrequencySelection;
  editable: boolean;
  saving: boolean;
  disabled: boolean;
  saved: boolean;
  now: number;
  error?: string;
  onChange: (selection: FrequencySelection) => void;
  onSave: (selection?: FrequencySelection) => void;
};

// ======================================================
// 共用工具
// ======================================================

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "發生未知錯誤，請稍後再試。";
}

function getSelectionError(selection: FrequencySelection): string | undefined {
  if (selection.mode === "none") {
    return "請先選擇回報頻率。";
  }

  if (!/^\d+$/.test(selection.days)) {
    return "請輸入 1～14 天的整數。";
  }

  const days = Number(selection.days);

  if (!Number.isInteger(days) || days < 1 || days > 14) {
    return "回報間隔須介於 1～14 天。";
  }

  const parsed = FrequencyInput.safeParse({
    reportEveryDays: days,
    reportTime: DEFAULT_REPORT_TIME,
  });

  if (!parsed.success) {
    return "回報頻率或時間不正確。";
  }

  return undefined;
}

function toFrequencyInput(selection: FrequencySelection): FrequencyInput | undefined {
  if (getSelectionError(selection)) {
    return undefined;
  }

  return FrequencyInput.parse({
    reportEveryDays: Number(selection.days),
    reportTime: DEFAULT_REPORT_TIME,
  });
}

function toSelection(input: FrequencyInput): FrequencySelection {
  const preset = PAGE_PRESETS.find((item) => item.reportEveryDays === input.reportEveryDays);

  const mode: FrequencyMode = preset ? (String(preset.reportEveryDays) as FrequencyMode) : "custom";

  return {
    mode,
    days: String(input.reportEveryDays),
    time: DEFAULT_REPORT_TIME,
  };
}

function isSameFrequency(
  first: FrequencyInput | undefined,
  second: FrequencyInput | undefined,
): boolean {
  if (!first || !second) {
    return false;
  }

  // 回報時間一律 23:59，只比天數
  return first.reportEveryDays === second.reportEveryDays;
}

function getStoredFrequency(task: FrequencyTask): FrequencyInput | undefined {
  if (task.reportEveryDays === null) {
    return undefined;
  }

  return {
    reportEveryDays: task.reportEveryDays,

    reportTime: task.reportTime,
  };
}

function getInitialSelection(task: FrequencyTask): FrequencySelection {
  const stored = getStoredFrequency(task);
  return stored ? toSelection(stored) : { mode: "none", days: "", time: task.reportTime };
}

function createInitialSelections(data: FrequencyData): FrequencySelections {
  const selections: FrequencySelections = {};

  for (const task of data.tasks) {
    selections[task.key] = getInitialSelection(task);
  }

  return selections;
}

// ======================================================
// 任務負責人
// ======================================================

function TaskAssignees({ task, data }: { task: FrequencyTask; data: FrequencyData }) {
  if (task.assignees.length === 0) {
    return <p className="text-xs text-ink-muted">尚未指定負責人</p>;
  }

  return (
    <div className="space-y-2">
      {task.assignees.map((assignee) => {
        const member = data.project.members.find((item) => item.id === assignee.memberId);

        const isMe = assignee.memberId === data.currentMemberId;

        return (
          <div key={assignee.memberId} className="space-y-1">
            <span className="flex min-w-0 items-center justify-end gap-1.5">
              {member && <Avatar member={member} size="xs" />}

              <span className="break-words text-right text-xs font-medium">
                {member?.displayName ?? "未知組員"}

                {isMe && "（我）"}
              </span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ======================================================
// 回報頻率任務卡片
// ======================================================

function FrequencyTaskCard({
  task,
  data,
  selection,
  editable,
  saving,
  disabled,
  saved,
  now,
  error,
  onChange,
  onSave,
}: TaskCardProps) {
  const shared = task.assignees.length > 1;
  const frequencyWindow = task.frequencyWindow;
  const locked = frequencyWindowLocked(frequencyWindow, now);
  const suggestedDays =
    frequencyWindow?.suggestedDays ??
    getSuggestedFrequency(task, todayInTaipei(new Date(now))).reportEveryDays;

  const stored = getStoredFrequency(task);

  const parsedSelection = toFrequencyInput(selection);

  const selectionError = getSelectionError(selection);

  const dirty = selection.mode !== "none" && !isSameFrequency(parsedSelection, stored);

  function selectPreset(days: 1 | 3 | 7) {
    onSave({
      mode: String(days) as FrequencyMode,
      days: String(days),
      time: DEFAULT_REPORT_TIME,
    });
  }

  function selectCustom() {
    // 切換自訂時保留目前天數及時間，
    // 避免使用者必須重新輸入。

    onChange({
      ...selection,
      mode: "custom",
      time: DEFAULT_REPORT_TIME,
    });
  }

  return (
    <article className="space-y-2 border-b border-line pb-3 last:border-b-0">
      {/* 任務名稱 */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-base font-bold">{task.title}</h3>
        </div>

        {(!editable || shared) && (
          <div className="min-w-0 max-w-[55%] space-y-1 text-right">
            {!editable && <TaskAssignees task={task} data={data} />}
            {shared && <Tag tone="warn">共同負責</Tag>}
          </div>
        )}
      </div>

      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1 text-xs">
        <p className="text-ink-muted">截止：{task.deadline}</p>
        {/* 12/19：目前設定跟系統建議一樣 → 灰色；不一樣 → 紅色 */}
        <span
          className={cx(
            "text-center",
            task.reportEveryDays !== null && task.reportEveryDays !== suggestedDays
              ? "font-medium text-danger"
              : "text-ink-muted",
          )}
        >
          {editable ? `系統建議：${suggestedDays} 天` : ""}
        </span>
        <div className="text-right">
          {editable &&
            frequencyWindow &&
            (locked ? (
              <span className="font-medium text-warn">已鎖定</span>
            ) : (
              <span className="font-medium tabular-nums text-warn">
                設定剩餘 {formatFrequencyRemaining(frequencyWindow.expiresAt, now)}
              </span>
            ))}
        </div>
      </div>

      {/* 其他組員的唯讀頻率資訊 */}
      {!editable && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs text-ink-muted">目前頻率</span>

            <span className="text-sm font-medium">{formatFrequency(task.reportEveryDays)}</span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-ink-muted">回報時間</span>

            <span className="text-sm font-medium">回報日 23:59 前</span>
          </div>
        </div>
      )}
      {/* 頻率設定 */}
      {editable && (
        <>
          <div className="space-y-2">
            {/* 四個頻率選項 */}
            <div
              role="group"
              aria-label={`${task.title}的回報頻率`}
              className="grid grid-cols-4 gap-1.5"
            >
              {PAGE_PRESETS.map((preset) => {
                const selected = selection.mode === String(preset.reportEveryDays);

                return (
                  <button
                    key={preset.reportEveryDays}
                    type="button"
                    aria-pressed={selected}
                    disabled={disabled || locked}
                    onClick={() => selectPreset(preset.reportEveryDays)}
                    className={[
                      "flex min-h-10 min-w-0",
                      "flex-col items-center",
                      "justify-center gap-1",
                      "rounded-lg border",
                      "px-1 py-2 text-xs",
                      "transition-colors",
                      "disabled:cursor-default",
                      "disabled:opacity-50",

                      selected
                        ? "border-brand bg-brand font-bold text-brand-ink"
                        : "cursor-pointer border-line bg-surface text-ink",
                    ].join(" ")}
                  >
                    <span>{preset.label}</span>
                  </button>
                );
              })}

              {/* 自訂選項 */}
              <button
                type="button"
                aria-pressed={selection.mode === "custom"}
                disabled={disabled || locked}
                onClick={selectCustom}
                className={[
                  "flex min-h-10 min-w-0",
                  "flex-col items-center",
                  "justify-center gap-1",
                  "rounded-lg border",
                  "px-1 py-2 text-xs",
                  "transition-colors",
                  "disabled:cursor-default",
                  "disabled:opacity-50",

                  selection.mode === "custom"
                    ? "border-brand bg-brand font-bold text-brand-ink"
                    : "cursor-pointer border-line bg-surface text-ink",
                ].join(" ")}
              >
                <span>自訂</span>
              </button>
            </div>

            {/* 自訂頻率輸入區 */}
            {selection.mode === "custom" && (
              <div className="space-y-2 rounded-lg border border-line bg-surface-muted p-2">
                <div className="flex items-center gap-1 text-sm">
                  <label htmlFor={`days-${task.key}`} className="shrink-0 text-xs text-ink-muted">
                    每
                  </label>

                  <input
                    id={`days-${task.key}`}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={14}
                    step={1}
                    value={selection.days}
                    disabled={disabled || locked}
                    aria-label="自訂回報間隔天數"
                    aria-invalid={
                      !/^\d+$/.test(selection.days) ||
                      Number(selection.days) < 1 ||
                      Number(selection.days) > 14
                    }
                    onChange={(event) =>
                      onChange({
                        ...selection,
                        days: event.target.value,
                      })
                    }
                    className="w-12 min-w-0 rounded-md border border-line bg-surface px-1 py-1.5 text-center text-sm outline-none focus:border-brand"
                  />

                  <span className="shrink-0 text-xs text-ink-muted">天</span>

                  <span className="min-w-0 flex-1 text-xs text-ink-muted">
                    回報一次（當天 23:59 前）
                  </span>

                  <Button
                    size="sm"
                    variant="ghost"
                    className="shrink-0 whitespace-nowrap"
                    loading={saving}
                    disabled={disabled || locked || Boolean(selectionError) || (!dirty && saved)}
                    onClick={() => onSave()}
                  >
                    儲存
                  </Button>
                </div>

                {!locked && selectionError && (
                  <p role="alert" className="text-xs font-medium text-danger">
                    {selectionError}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* 儲存失敗 */}
          {error && (
            <Banner tone="danger" title="儲存失敗">
              {error}
            </Banner>
          )}

          {/* 預設選項立即儲存；自訂輸入確認後儲存。 */}
          {locked ? (
            <p role="status" className="text-xs font-medium text-ok">
              
              {frequencyWindow?.autoApplied ? "已自動套用建議頻率" : "設定期限已過，無法再修改。"}
            </p>
          ) : saving ? (
            <p role="status" className="text-xs text-ink-muted">
              儲存中…
            </p>
          ) : saved && !dirty ? (
            <p role="status" className="text-xs font-medium text-ok">
              已儲存
            </p>
          ) : null}
        </>
      )}
    </article>
  );
}

// ======================================================
// 頁面入口
// ======================================================

export function FrequencyPage({ pid, draftId, mid }: FrequencyPageProps) {
  const [data, setData] = useState<FrequencyData | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const [loading, setLoading] = useState(true);

  const [loadError, setLoadError] = useState("");

  const [loadVersion, setLoadVersion] = useState(0);

  const [selections, setSelections] = useState<FrequencySelections>({});

  const [savedKeys, setSavedKeys] = useState<string[]>([]);

  const [taskErrors, setTaskErrors] = useState<Record<string, string>>({});

  const [savingKey, setSavingKey] = useState<string | null>(null);

  const [reloadRequired, setReloadRequired] = useState(false);

  const savingRef = useRef(false);
  const [remoteChanged, setRemoteChanged] = useState(false);
  // 有人改了頻率或分工：沒有未儲存的修改就直接重新讀取（12/14 組上回饋），有的話只提示，不蓋掉正在改的內容
  const unsavedRef = useRef(false);
  useProjectReadRefresh(
    pid,
    "frequency",
    () => {
      if (savingRef.current || unsavedRef.current) setRemoteChanged(true);
      else setLoadVersion((previous) => previous + 1);
    },
    pid !== "demo",
  );

  const projectPath = `/p/${encodeURIComponent(pid)}${mid ? `/milestones/${encodeURIComponent(mid)}` : ""}`;

  const basePath = `${projectPath}/division`;

  // ====================================================
  // 初始資料讀取
  // ====================================================

  useEffect(() => {
    let cancelled = false;

    const request =
      pid === "demo"
        ? mid
          ? loadMockMilestoneFrequencyData(mid, draftId)
          : loadDemoFrequencyData()
        : loadFrequencyData(pid, draftId, mid);

    void request
      .then((result) => {
        if (cancelled) {
          return;
        }

        setData(result);
        setNow(Date.now());

        setSelections(createInitialSelections(result));

        setSavedKeys([]);
        setTaskErrors({});
        setLoadError("");
        setReloadRequired(false);
        setRemoteChanged(false);
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }

        setData(null);

        setLoadError(getErrorMessage(error));
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [pid, draftId, mid, loadVersion]);

  // 倒數要自己往前走（只顯示到分鐘，15 秒更新一次）；Mock 由下面的計時器每秒更新
  useEffect(() => {
    if (pid === "demo") return;
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [pid]);

  // The Mock snapshot persists each task's original window. Only reconcile due
  // unset tasks; other tasks' unsaved input is never replaced by the timer.
  useEffect(() => {
    if (!data?.isDemo || !mid || reloadRequired) return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (
        savingRef.current ||
        !data.tasks.some(
          (task) =>
            task.reportEveryDays === null && frequencyWindowLocked(task.frequencyWindow, current),
        )
      )
        return;
      try {
        const snapshot = loadMockWeek2Active(mid);
        if (snapshot.draft.id !== data.draftId) {
          setReloadRequired(true);
          return;
        }
        setData((previous) =>
          previous && previous.draftId === snapshot.draft.id
            ? {
                ...previous,
                tasks: previous.tasks.map((task) => {
                  const stored = snapshot.draft.tasks.find((item) => item.key === task.key);
                  const frequencyWindow = snapshot.frequencyWindows?.[task.key];
                  if (!stored || !frequencyWindowLocked(frequencyWindow, current)) return task;
                  return {
                    ...task,
                    reportEveryDays: stored.reportEveryDays,
                    reportTime: stored.reportTime,
                    frequencyWindow,
                  };
                }),
              }
            : previous,
        );
      } catch {
        setReloadRequired(true);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [data, mid, reloadRequired]);

  // ====================================================
  // 未儲存資料
  // ====================================================

  const hasUnsavedChanges =
    data?.tasks.some((task) => {
      if (
        !canEditFrequency(task, data.currentMemberId) ||
        frequencyWindowLocked(task.frequencyWindow, now)
      ) {
        return false;
      }

      const selection = selections[task.key];

      if (!selection || selection.mode === "none") {
        return false;
      }

      return !isSameFrequency(toFrequencyInput(selection), getStoredFrequency(task));
    }) ?? false;
  useEffect(() => {
    unsavedRef.current = hasUnsavedChanges;
  }, [hasUnsavedChanges]);

  useEffect(() => {
    if (!hasUnsavedChanges && !savingKey) {
      return;
    }

    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }

    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [hasUnsavedChanges, savingKey]);

  // ====================================================
  // 重新載入
  // ====================================================

  function handleRefresh() {
    if (savingRef.current) {
      return;
    }

    if (hasUnsavedChanges && !window.confirm("尚有未儲存的頻率設定，確定重新載入？")) {
      return;
    }

    setLoading(true);
    setLoadError("");
    setTaskErrors({});

    setLoadVersion((previous) => previous + 1);
  }

  // ====================================================
  // 修改選擇
  // ====================================================

  function handleSelectionChange(taskKey: string, selection: FrequencySelection) {
    if (!data || savingRef.current || reloadRequired) {
      return;
    }

    const task = data.tasks.find((item) => item.key === taskKey);

    if (
      !task ||
      !canEditFrequency(task, data.currentMemberId) ||
      frequencyWindowLocked(task.frequencyWindow, Date.now())
    ) {
      return;
    }

    setSelections((previous) => ({
      ...previous,
      [taskKey]: selection,
    }));

    setTaskErrors((previous) => {
      const next = {
        ...previous,
      };

      delete next[taskKey];

      return next;
    });

    setSavedKeys((previous) => previous.filter((key) => key !== taskKey));
  }

  // ====================================================
  // 儲存頻率
  // ====================================================

  async function handleSave(taskKey: string, requested?: FrequencySelection) {
    if (!data || savingRef.current || reloadRequired) {
      return;
    }

    const task = data.tasks.find((item) => item.key === taskKey);

    const selection = requested ?? selections[taskKey];

    if (
      !task ||
      !selection ||
      !canEditFrequency(task, data.currentMemberId) ||
      frequencyWindowLocked(task.frequencyWindow, Date.now())
    ) {
      return;
    }

    const input = toFrequencyInput(selection);

    if (!input) {
      setTaskErrors((previous) => ({
        ...previous,

        [taskKey]: getSelectionError(selection) ?? "回報頻率不正確。",
      }));

      return;
    }

    // 共同負責採 Last Write Wins。
    // 修改前提醒所有負責人共用頻率。

    if (
      task.assignees.length > 1 &&
      !window.confirm(
        [
          `任務：${task.title}`,
          "",
          `回報頻率：${formatFrequency(input.reportEveryDays)}`,
          `回報時間：${input.reportTime}`,
          "",
          "此任務由多人共同負責。",
          "儲存後將影響所有負責人，",
          "並以最後一次成功儲存的設定為準。",
          "",
          "確定儲存？",
        ].join("\n"),
      )
    ) {
      return;
    }

    if (isSameFrequency(input, getStoredFrequency(task))) {
      setSelections((previous) => ({ ...previous, [taskKey]: selection }));
      setSavedKeys((previous) => [...new Set([...previous, taskKey])]);
      return;
    }
    savingRef.current = true;
    setSelections((previous) => ({ ...previous, [taskKey]: selection }));
    setSavedKeys((previous) => previous.filter((key) => key !== taskKey));

    setSavingKey(taskKey);

    setTaskErrors((previous) => {
      const next = {
        ...previous,
      };

      delete next[taskKey];

      return next;
    });

    try {
      let savedFrequency: FrequencyInput;

      if (data.isDemo) {
        if (mid) saveMockWeek2Frequency(mid, task.key, data.currentMemberId, input);
        else saveDemoTaskFrequency(task.key, data.currentMemberId, input);

        savedFrequency = input;
      } else {
        if (!task.taskId) {
          throw new Error("缺少正式任務 ID，無法儲存。");
        }

        const result = await saveTaskFrequency(task.taskId, input);

        // 使用路由 pid，
        // 不使用不存在的 data.project.id。

        if (result.projectId !== pid || result.draftId !== data.draftId) {
          throw new FrequencyError("正式分工版本已變更，請重新整理。", "TASK_INACTIVE", 409);
        }

        savedFrequency = {
          reportEveryDays: result.reportEveryDays,

          reportTime: result.reportTime,
        };
      }

      // 只有儲存成功才更新目前頻率。

      setData((previous) => {
        if (!previous) {
          return previous;
        }

        return {
          ...previous,

          tasks: previous.tasks.map((item) =>
            item.key === taskKey
              ? {
                  ...item,
                  ...savedFrequency,
                }
              : item,
          ),
        };
      });

      setSelections((previous) => ({
        ...previous,

        [taskKey]: {
          ...toSelection(savedFrequency),

          // 若使用者選擇自訂，
          // 儲存後仍保留自訂輸入畫面。

          mode: selection.mode === "custom" ? "custom" : toSelection(savedFrequency).mode,
        },
      }));

      setSavedKeys((previous) => [...new Set([...previous, taskKey])]);
    } catch (error: unknown) {
      setSelections((previous) => ({ ...previous, [taskKey]: getInitialSelection(task) }));
      setTaskErrors((previous) => ({
        ...previous,

        [taskKey]: getErrorMessage(error),
      }));

      if (!data.isDemo) {
        setReloadRequired(true);
      }
    } finally {
      savingRef.current = false;
      setSavingKey(null);
    }
  }

  // ====================================================
  // Mock 組員身分切換
  // ====================================================

  function handleDemoMemberChange(memberId: string) {
    if (!data?.isDemo || savingRef.current) {
      return;
    }

    if (!data.project.members.some((member) => member.id === memberId)) {
      return;
    }

    if (hasUnsavedChanges && !window.confirm("尚有未儲存的設定，確定切換組員？")) {
      return;
    }

    setData({
      ...data,
      currentMemberId: memberId,
    });

    setSelections(createInitialSelections(data));

    setSavedKeys([]);
    setTaskErrors({});
    setReloadRequired(false);
  }

  // ====================================================
  // Loading
  // ====================================================

  if (loading) {
    return (
      <main className="mx-auto w-full max-w-[480px] space-y-4 px-4 py-5">
        <h1 className="text-2xl font-bold">我的回報頻率</h1>

        <Card>
          <div
            role="status"
            className="flex items-center justify-center gap-2 py-8 text-sm text-ink-muted"
          >
            <span
              aria-hidden="true"
              className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent"
            />
            正在讀取正式分工及回報頻率…
          </div>
        </Card>
      </main>
    );
  }

  // ====================================================
  // 讀取失敗
  // ====================================================

  if (loadError || !data) {
    return (
      <main className="mx-auto w-full max-w-[480px] space-y-4 px-4 py-5">
        <h1 className="text-2xl font-bold">我的回報頻率</h1>

        <Banner tone="danger" title="無法讀取回報頻率">
          {loadError || "找不到正式生效的分工。"}
        </Banner>

        <Button block onClick={handleRefresh}>
          重新載入
        </Button>

        {draftId && (pid !== "demo" || mid) && (
          <Link
            href={`${basePath}/frequency`}
            className={buttonClass({
              block: true,
              variant: "ghost",
            })}
          >
            查看目前生效的分工
          </Link>
        )}

        {!mid && (
          <Link
            href={`${basePath}/confirm`}
            className={buttonClass({ block: true, variant: "ghost" })}
          >
            返回全組確認
          </Link>
        )}

        <Link href={projectPath} className="block text-center text-sm text-ink-muted underline">
          {mid ? "返回 Milestone" : "返回專題首頁"}
        </Link>
      </main>
    );
  }

  // ====================================================
  // 顯示資料
  // ====================================================

  const { project, tasks, isDemo, currentMemberId } = data;

  const currentMember = project.members.find((member) => member.id === currentMemberId);

  const myTasks = tasks.filter((task) => canEditFrequency(task, currentMemberId));

  const otherTasks = tasks.filter((task) => !canEditFrequency(task, currentMemberId));

  // 未設定的頻率可留空；僅阻止尚未儲存的主動修改。
  const canFinish = !savingKey && !reloadRequired && !hasUnsavedChanges;

  const confirmPath = mid
    ? projectPath
    : isDemo
      ? `${basePath}/confirm`
      : `${basePath}/confirm?draftId=${encodeURIComponent(data.draftId)}`;

  // ====================================================
  // UI
  // ====================================================

  return (
    <main className="mx-auto w-full max-w-[480px] space-y-4 px-4 py-5">
      {/* 標題 */}
      <header className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <Link
            href={confirmPath}
            aria-label={mid ? "返回 Milestone" : "返回全組確認"}
            className="shrink-0 text-2xl leading-none"
            onClick={(event) => {
              if (
                savingRef.current ||
                (hasUnsavedChanges && !window.confirm("尚有未儲存的設定，確定離開？"))
              ) {
                event.preventDefault();
              }
            }}
          >
            ‹
          </Link>
          <h1 className="min-w-0 flex-1 text-2xl font-bold">我的回報頻率</h1>

          {isDemo && <Tag tone="neutral">Mock 模式</Tag>}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-ink-muted">{project.teamName}</p>
          {currentMember && (
            <div className="flex items-center gap-2">
              <Avatar member={currentMember} size="sm" />

              <span className="text-xs text-ink-muted">
                {currentMember.displayName}
                （我）
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" size="sm" disabled={Boolean(savingKey)} onClick={handleRefresh}>
            重新整理
          </Button>
        </div>
      </header>

      {remoteChanged && !reloadRequired && (
        <p role="status" className="text-xs text-ink-muted">
          資料可能已更新，請重新整理取得最新設定。
        </p>
      )}
      {/* 重新整理提示 */}
      {reloadRequired && (
        <>
          <Banner tone="danger" title="需要重新取得最新資料">
            無法確認目前的正式設定， 請重新載入後再操作。
          </Banner>

          <Button block variant="ghost" onClick={handleRefresh}>
            重新載入最新頻率
          </Button>
        </>
      )}

      {/* 我的任務 */}
      <section aria-label="我的負責項目" className="space-y-3">
        {myTasks.length === 0 && (
          <Card>
            <p className="py-3 text-sm text-ink-muted">目前沒有需要你設定回報頻率的任務。</p>
          </Card>
        )}

        {myTasks.map((task) => (
          <FrequencyTaskCard
            key={task.key}
            task={task}
            data={data}
            selection={
              frequencyWindowLocked(task.frequencyWindow, now)
                ? getInitialSelection(task)
                : (selections[task.key] ?? getInitialSelection(task))
            }
            now={now}
            editable
            saving={savingKey === task.key}
            disabled={Boolean(savingKey) || reloadRequired}
            saved={savedKeys.includes(task.key)}
            error={taskErrors[task.key]}
            onChange={(selection) => handleSelectionChange(task.key, selection)}
            onSave={(selection) => void handleSave(task.key, selection)}
          />
        ))}
        {myTasks.some((task) => !frequencyWindowLocked(task.frequencyWindow, now)) && (
          <p className="text-xs text-ink-muted">回報日當天23:59前回報就好，已先套用建議</p>
        )}
      </section>

      {/* 其他組員的任務 */}
      <details className="space-y-3 border-b border-line pb-3">
        <summary className="cursor-pointer text-sm font-bold">
          其他組員的任務（{otherTasks.length} 項）
          <span className="ml-2 inline-block">
            <Tag tone="neutral">僅供查看</Tag>
          </span>
        </summary>
        {otherTasks.length === 0 && <p className="text-sm text-ink-muted">沒有其他組員的任務。</p>}
        {otherTasks.map((task) => (
          <FrequencyTaskCard
            key={task.key}
            task={task}
            data={data}
            selection={selections[task.key] ?? getInitialSelection(task)}
            editable={false}
            now={now}
            saving={false}
            disabled
            saved={false}
            onChange={() => {}}
            onSave={() => {}}
          />
        ))}
      </details>

      {/* 完成設定 */}
      {/* 暫時保留原本首頁跳轉方式。 */}
      {canFinish ? (
        <Link
          href={projectPath}
          className={buttonClass({
            block: true,
          })}
        >
          完成
        </Link>
      ) : (
        <div className="space-y-2">
          <Button block disabled>
            完成
          </Button>

          <p className="text-center text-xs text-ink-muted">請先儲存尚未完成的頻率設定。</p>
        </div>
      )}

      {/* Mock 測試工具 */}
      {isDemo && (
        <details className="space-y-3 rounded-lg border border-dashed border-line bg-surface-muted p-3">
          <summary className="cursor-pointer text-sm font-medium">Mock 測試工具</summary>

          <p className="text-xs text-ink-muted">
            可切換組員身分， 測試任務負責人權限及共同回報頻率。 正式環境不會顯示此區塊。
          </p>

          {mid && (
            <Button
              block
              variant="ghost"
              size="sm"
              disabled={Boolean(savingKey)}
              onClick={() => {
                if (!window.confirm("模擬此 Milestone 所有頻率設定期限到期？未儲存的修改將捨棄。"))
                  return;
                try {
                  expireMockWeek2FrequencyWindows(mid);
                  setNow(Date.now());
                  setLoading(true);
                  setLoadVersion((previous) => previous + 1);
                } catch (error) {
                  setLoadError(getErrorMessage(error));
                }
              }}
            >
              模擬設定期限到期
            </Button>
          )}

          <label htmlFor="demo-frequency-member" className="block text-xs font-medium">
            目前操作身分
          </label>

          <select
            id="demo-frequency-member"
            value={currentMemberId}
            disabled={Boolean(savingKey)}
            onChange={(event) => handleDemoMemberChange(event.target.value)}
            className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
          >
            {project.members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.displayName}
              </option>
            ))}
          </select>
        </details>
      )}
    </main>
  );
}

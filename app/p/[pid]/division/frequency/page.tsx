"use client";

// owner：A（W1）
// STEP 19：正式任務回報頻率設定。
// 共同負責任務採 Last Write Wins。
// 支援預設頻率及自訂回報間隔、時間。

import Link from "next/link";
import { use, useEffect, useRef, useState } from "react";

import { Avatar } from "@/components/ui/Avatar";
import { Banner } from "@/components/ui/Banner";
import { Button, buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Tag } from "@/components/ui/Tag";

import {
  canEditFrequency,
  formatFrequency,
  FrequencyError,
  getSuggestedFrequency,
  loadDemoFrequencyData,
  loadFrequencyData,
  saveDemoTaskFrequency,
  saveTaskFrequency,
  type FrequencyData,
  type FrequencyTask,
} from "@/components/division/frequency";

import { DEFAULT_REPORT_TIME } from "@/lib/rules/suggest-frequency";

import { FrequencyInput } from "@/lib/schemas/api";

// ======================================================
// 頁面預設選項
// ======================================================

// 依照 LoFi Prototype 設定畫面選項。
// 不修改 D 的共用 FREQUENCY_PRESETS 及建議規則。

const PAGE_PRESETS = [
  {
    label: "每 3 天",
    reportEveryDays: 3,
  },
  {
    label: "每週",
    reportEveryDays: 7,
  },
  {
    label: "每 2 週",
    reportEveryDays: 14,
  },
] as const;

// ======================================================
// 型別
// ======================================================

type PageProps = {
  params: Promise<{
    pid: string;
  }>;

  searchParams: Promise<{
    draftId?: string | string[];
  }>;
};

type FrequencyPageProps = {
  pid: string;
  draftId?: string;
};

type FrequencyMode = "3" | "7" | "14" | "custom";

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
  error?: string;
  onChange: (selection: FrequencySelection) => void;
  onSave: () => void;
};

// ======================================================
// 共用工具
// ======================================================

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "發生未知錯誤，請稍後再試。";
}

function isValidTime(time: string): boolean {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
}

function getSelectionError(selection: FrequencySelection): string | undefined {
  if (!/^\d+$/.test(selection.days)) {
    return "請輸入 1～14 天的整數。";
  }

  const days = Number(selection.days);

  if (!Number.isInteger(days) || days < 1 || days > 14) {
    return "回報間隔須介於 1～14 天。";
  }

  if (!isValidTime(selection.time)) {
    return "請選擇有效的回報時間。";
  }

  const parsed = FrequencyInput.safeParse({
    reportEveryDays: days,
    reportTime: selection.time,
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
    reportTime: selection.time,
  });
}

function toSelection(input: FrequencyInput): FrequencySelection {
  const preset = PAGE_PRESETS.find((item) => item.reportEveryDays === input.reportEveryDays);

  const mode: FrequencyMode =
    preset && input.reportTime === DEFAULT_REPORT_TIME
      ? (String(preset.reportEveryDays) as FrequencyMode)
      : "custom";

  return {
    mode,
    days: String(input.reportEveryDays),
    time: input.reportTime,
  };
}

function isSameFrequency(
  first: FrequencyInput | undefined,
  second: FrequencyInput | undefined,
): boolean {
  if (!first || !second) {
    return false;
  }

  return first.reportEveryDays === second.reportEveryDays && first.reportTime === second.reportTime;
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
  return toSelection(getStoredFrequency(task) ?? getSuggestedFrequency(task));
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
          <div key={assignee.memberId} className="flex items-center justify-between gap-3">
            <span className="min-w-0 flex-1 break-words text-xs text-ink-muted">
              {assignee.part || ""}
            </span>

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
  error,
  onChange,
  onSave,
}: TaskCardProps) {
  const suggested = getSuggestedFrequency(task);

  const suggestedSelection = toSelection(suggested);

  const shared = task.assignees.length > 1;

  const stored = getStoredFrequency(task);

  const parsedSelection = toFrequencyInput(selection);

  const selectionError = getSelectionError(selection);

  const dirty = !isSameFrequency(parsedSelection, stored);

  function selectPreset(days: 3 | 7 | 14) {
    onChange({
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
    });
  }

  return (
    <Card className="space-y-3">
      {/* 任務名稱 */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-sm font-bold">{task.title}</h3>

          <p className="mt-1 text-xs text-ink-muted">截止：{task.deadline}</p>
        </div>

        <div className="flex flex-col items-end gap-1">
          {shared && <Tag>共同負責</Tag>}

          {!editable && <Tag tone="neutral">僅供查看</Tag>}

          {editable && saved && !dirty && <Tag tone="ok">已儲存</Tag>}

          {editable && dirty && <Tag tone="warn">尚未儲存</Tag>}
        </div>
      </div>

      {/* 負責人 */}
      <TaskAssignees task={task} data={data} />

      {/* 目前頻率 */}
      <div className="space-y-2 border-t border-line pt-3">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-ink-muted">目前頻率</span>

          <span className="text-sm font-medium">{formatFrequency(task.reportEveryDays)}</span>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-ink-muted">目前回報時間</span>

          <span className="text-sm font-medium">{task.reportTime}</span>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-ink-muted">系統建議</span>

          <span className="text-sm font-bold text-ok">
            {formatFrequency(suggested.reportEveryDays)}
          </span>
        </div>
      </div>

      {/* 非任務負責人 */}
      {!editable && (
        <p className="rounded-lg bg-surface-muted p-2.5 text-xs text-ink-muted">
          僅此任務的負責人可以修改回報頻率。
        </p>
      )}

      {/* 頻率設定 */}
      {editable && (
        <>
          {shared && (
            <Banner tone="warn" title="此任務由多人共同負責">
              所有負責人共用同一個回報頻率。 修改後會影響其他負責人，
              並以最後一次成功儲存的設定為準。 請先與共同負責人協調。
            </Banner>
          )}

          <div className="space-y-3">
            <p className="text-xs font-bold">選擇回報頻率</p>

            {/* 四個頻率選項 */}
            <div
              role="group"
              aria-label={`${task.title}的回報頻率`}
              className="grid grid-cols-4 gap-1.5"
            >
              {PAGE_PRESETS.map((preset) => {
                const selected = selection.mode === String(preset.reportEveryDays);

                const recommended = suggestedSelection.mode === String(preset.reportEveryDays);

                return (
                  <button
                    key={preset.reportEveryDays}
                    type="button"
                    aria-pressed={selected}
                    disabled={disabled}
                    onClick={() => selectPreset(preset.reportEveryDays)}
                    className={[
                      "flex min-h-[60px] min-w-0",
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

                    {recommended ? (
                      <Tag tone="ok">建議</Tag>
                    ) : (
                      <span
                        className={["text-[11px]", selected ? "opacity-80" : "text-ink-muted"].join(
                          " ",
                        )}
                      >
                        {DEFAULT_REPORT_TIME}
                      </span>
                    )}
                  </button>
                );
              })}

              {/* 自訂選項 */}
              <button
                type="button"
                aria-pressed={selection.mode === "custom"}
                disabled={disabled}
                onClick={selectCustom}
                className={[
                  "flex min-h-[60px] min-w-0",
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

                {suggestedSelection.mode === "custom" ? (
                  <Tag tone="ok">建議</Tag>
                ) : (
                  <span
                    className={[
                      "text-[11px]",
                      selection.mode === "custom" ? "opacity-80" : "text-ink-muted",
                    ].join(" ")}
                  >
                    自行設定
                  </span>
                )}
              </button>
            </div>

            {/* 自訂頻率輸入區 */}
            {selection.mode === "custom" && (
              <div className="space-y-2 rounded-lg border border-line bg-surface-muted p-3">
                <p className="text-xs font-bold">自訂回報頻率</p>

                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <label htmlFor={`days-${task.key}`} className="text-xs text-ink-muted">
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
                    disabled={disabled}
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
                    className="w-16 rounded-md border border-line bg-surface px-2 py-1.5 text-center text-sm outline-none focus:border-brand"
                  />

                  <span className="text-xs text-ink-muted">天，</span>

                  <input
                    id={`time-${task.key}`}
                    type="time"
                    step={60}
                    value={selection.time}
                    disabled={disabled}
                    aria-label="自訂回報時間"
                    aria-invalid={!isValidTime(selection.time)}
                    onChange={(event) =>
                      onChange({
                        ...selection,
                        time: event.target.value,
                      })
                    }
                    className="min-w-0 rounded-md border border-line bg-surface px-2 py-1.5 text-sm outline-none focus:border-brand"
                  />

                  <span className="text-xs text-ink-muted">提醒</span>
                </div>

                <p className="text-xs text-ink-muted">可設定 1～14 天， 回報時間採台灣時間。</p>

                {selectionError && (
                  <p role="alert" className="text-xs font-medium text-danger">
                    {selectionError}
                  </p>
                )}
              </div>
            )}

            {/* 選擇結果 */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-ink-muted">
                {parsedSelection
                  ? `選擇：${formatFrequency(
                      parsedSelection.reportEveryDays,
                    )}，${parsedSelection.reportTime}`
                  : "請完成有效的頻率設定。"}
              </p>

              <Button
                size="sm"
                variant="ghost"
                disabled={disabled}
                onClick={() => onChange(toSelection(suggested))}
              >
                採用建議
              </Button>
            </div>
          </div>

          {/* 儲存失敗 */}
          {error && (
            <Banner tone="danger" title="儲存失敗">
              {error}
            </Banner>
          )}

          {/* 儲存按鈕 */}
          <Button
            block
            variant="ghost"
            loading={saving}
            disabled={disabled || Boolean(selectionError) || (!dirty && saved)}
            onClick={onSave}
          >
            {saving
              ? "儲存中…"
              : saved && !dirty
                ? "已儲存"
                : shared
                  ? "儲存共同回報頻率"
                  : "儲存此項頻率"}
          </Button>
        </>
      )}
    </Card>
  );
}

// ======================================================
// 頁面入口
// ======================================================

export default function Page({ params, searchParams }: PageProps) {
  const { pid } = use(params);

  const query = use(searchParams);

  const draftId = typeof query.draftId === "string" ? query.draftId : undefined;

  return <FrequencyPage key={`${pid}:${draftId ?? ""}`} pid={pid} draftId={draftId} />;
}

// ======================================================
// 回報頻率頁
// ======================================================

function FrequencyPage({ pid, draftId }: FrequencyPageProps) {
  const [data, setData] = useState<FrequencyData | null>(null);

  const [loading, setLoading] = useState(true);

  const [loadError, setLoadError] = useState("");

  const [loadVersion, setLoadVersion] = useState(0);

  const [selections, setSelections] = useState<FrequencySelections>({});

  const [savedKeys, setSavedKeys] = useState<string[]>([]);

  const [taskErrors, setTaskErrors] = useState<Record<string, string>>({});

  const [savingKey, setSavingKey] = useState<string | null>(null);

  const [reloadRequired, setReloadRequired] = useState(false);

  const [showOtherTasks, setShowOtherTasks] = useState(false);

  const savingRef = useRef(false);

  const projectPath = `/p/${encodeURIComponent(pid)}`;

  const basePath = `${projectPath}/division`;

  // ====================================================
  // 初始資料讀取
  // ====================================================

  useEffect(() => {
    let cancelled = false;

    const request = pid === "demo" ? loadDemoFrequencyData() : loadFrequencyData(pid, draftId);

    void request
      .then((result) => {
        if (cancelled) {
          return;
        }

        setData(result);

        setSelections(createInitialSelections(result));

        setSavedKeys([]);
        setTaskErrors({});
        setLoadError("");
        setReloadRequired(false);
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
  }, [pid, draftId, loadVersion]);

  // ====================================================
  // 未儲存資料
  // ====================================================

  const hasUnsavedChanges =
    data?.tasks.some((task) => {
      if (!canEditFrequency(task, data.currentMemberId)) {
        return false;
      }

      const selection = selections[task.key];

      if (!selection) {
        return true;
      }

      return !isSameFrequency(toFrequencyInput(selection), getStoredFrequency(task));
    }) ?? false;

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

    if (!task || !canEditFrequency(task, data.currentMemberId)) {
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

  async function handleSave(taskKey: string) {
    if (!data || savingRef.current || reloadRequired) {
      return;
    }

    const task = data.tasks.find((item) => item.key === taskKey);

    const selection = selections[taskKey];

    if (!task || !selection || !canEditFrequency(task, data.currentMemberId)) {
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

    savingRef.current = true;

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
        saveDemoTaskFrequency(task.key, data.currentMemberId, input);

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
        <h1 className="text-xl font-bold">回報頻率</h1>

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
        <h1 className="text-xl font-bold">回報頻率</h1>

        <Banner tone="danger" title="無法讀取回報頻率">
          {loadError || "找不到正式生效的分工。"}
        </Banner>

        <Button block onClick={handleRefresh}>
          重新載入
        </Button>

        {draftId && pid !== "demo" && (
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

        <Link
          href={`${basePath}/confirm`}
          className={buttonClass({
            block: true,
            variant: "ghost",
          })}
        >
          返回全組確認
        </Link>

        <Link href={projectPath} className="block text-center text-sm text-ink-muted underline">
          返回專題首頁
        </Link>
      </main>
    );
  }

  // ====================================================
  // 顯示資料
  // ====================================================

  const { project, tasks, version, isDemo, currentMemberId } = data;

  const currentMember = project.members.find((member) => member.id === currentMemberId);

  const myTasks = tasks.filter((task) => canEditFrequency(task, currentMemberId));

  const otherTasks = tasks.filter((task) => !canEditFrequency(task, currentMemberId));

  const configuredCount = myTasks.filter((task) => {
    const stored = getStoredFrequency(task);

    const selection = selections[task.key];

    if (!stored || !selection) {
      return false;
    }

    return isSameFrequency(toFrequencyInput(selection), stored);
  }).length;

  const total = myTasks.length;

  const percentage = total > 0 ? Math.round((configuredCount / total) * 100) : 100;

  const canFinish =
    configuredCount === total && !savingKey && !reloadRequired && !hasUnsavedChanges;

  const confirmPath = isDemo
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
          <h1 className="text-xl font-bold">回報頻率</h1>

          {isDemo && <Tag tone="neutral">Mock 模式</Tag>}
        </div>

        <p className="text-sm text-ink-muted">
          {project.teamName} · 分工版本 {version}
        </p>

        {currentMember && (
          <div className="flex items-center gap-2">
            <Avatar member={currentMember} size="sm" />

            <span className="text-xs text-ink-muted">
              {currentMember.displayName}
              （我）
            </span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <Link
            href={confirmPath}
            className="text-sm text-ink-muted underline"
            onClick={(event) => {
              if (
                savingRef.current ||
                (hasUnsavedChanges && !window.confirm("尚有未儲存的設定，確定離開？"))
              ) {
                event.preventDefault();
              }
            }}
          >
            返回全組確認
          </Link>

          <Button variant="ghost" size="sm" disabled={Boolean(savingKey)} onClick={handleRefresh}>
            重新整理
          </Button>
        </div>
      </header>

      {/* 說明 */}
      <Banner tone="ok" title="分工已正式生效">
        請依照任務的截止日期設定回報頻率， 可選擇預設選項或自行設定回報間隔及時間。
      </Banner>

      {/* 建議規則 */}
      <Card className="space-y-2">
        <h2 className="text-sm font-bold">系統建議規則</h2>

        <div className="space-y-1.5 text-xs text-ink-muted">
          <div className="flex justify-between gap-2">
            <span>距離截止日 4 天以內</span>

            <span className="font-medium">每 2 天</span>
          </div>

          <div className="flex justify-between gap-2">
            <span>距離截止日 5～14 天</span>

            <span className="font-medium">每週</span>
          </div>

          <div className="flex justify-between gap-2">
            <span>距離截止日超過 14 天</span>

            <span className="font-medium">每 2 週</span>
          </div>
        </div>

        <p className="border-t border-line pt-2 text-xs text-ink-muted">
          預設回報時間為 {DEFAULT_REPORT_TIME}。 系統建議不會自動覆蓋目前設定。
        </p>
      </Card>

      {/* 設定進度 */}
      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-bold">我的設定進度</h2>

          <span className="text-xs text-ink-muted">{percentage}%</span>
        </div>

        <div className="flex items-end justify-between">
          <p className="text-2xl font-bold">
            {configuredCount}

            <span className="text-base font-medium text-ink-muted">/{total}</span>
          </p>

          <p className="text-xs text-ink-muted">已設定任務</p>
        </div>

        <div
          role="progressbar"
          aria-label="回報頻率設定進度"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percentage}
          className="h-2.5 overflow-hidden rounded-full bg-surface-muted"
        >
          <div
            className="h-full rounded-full bg-ok transition-all"
            style={{
              width: `${percentage}%`,
            }}
          />
        </div>

        <p className="text-xs text-ink-muted">保留系統預設頻率也算已設定， 不需要重複儲存。</p>
      </Card>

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
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-bold">我的負責項目</h2>

          <Tag>{myTasks.length} 項</Tag>
        </div>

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
            selection={selections[task.key] ?? getInitialSelection(task)}
            editable
            saving={savingKey === task.key}
            disabled={Boolean(savingKey) || reloadRequired}
            saved={savedKeys.includes(task.key)}
            error={taskErrors[task.key]}
            onChange={(selection) => handleSelectionChange(task.key, selection)}
            onSave={() => void handleSave(task.key)}
          />
        ))}
      </section>

      {/* 其他組員的任務 */}
      <section className="space-y-3">
        <Card>
          <button
            type="button"
            aria-expanded={showOtherTasks}
            onClick={() => setShowOtherTasks((previous) => !previous)}
            className="flex w-full cursor-pointer items-center justify-between gap-3 text-left"
          >
            <span className="text-sm font-bold">
              其他組員的任務
              <span className="ml-2 text-xs font-normal text-ink-muted">
                {otherTasks.length} 項
              </span>
            </span>

            <span aria-hidden="true" className="text-sm text-ink-muted">
              {showOtherTasks ? "▲" : "▼"}
            </span>
          </button>
        </Card>

        {showOtherTasks && otherTasks.length === 0 && (
          <Card>
            <p className="text-sm text-ink-muted">沒有其他組員的任務。</p>
          </Card>
        )}

        {showOtherTasks &&
          otherTasks.map((task) => (
            <FrequencyTaskCard
              key={task.key}
              task={task}
              data={data}
              selection={selections[task.key] ?? getInitialSelection(task)}
              editable={false}
              saving={false}
              disabled
              saved={false}
              onChange={() => {}}
              onSave={() => {}}
            />
          ))}
      </section>

      {/* 完成設定 */}
      {/* 暫時保留原本首頁跳轉方式。 */}
      {canFinish ? (
        <Link
          href={projectPath}
          className={buttonClass({
            block: true,
          })}
        >
          完成設定，返回專題首頁
        </Link>
      ) : (
        <div className="space-y-2">
          <Button block disabled>
            完成設定
          </Button>

          <p className="text-center text-xs text-ink-muted">請先儲存尚未完成的頻率設定。</p>
        </div>
      )}

      {/* Mock 測試工具 */}
      {isDemo && (
        <Card className="space-y-3 border-dashed bg-surface-muted">
          <h2 className="text-sm font-bold">Mock 測試工具</h2>

          <p className="text-xs text-ink-muted">
            可切換組員身分， 測試任務負責人權限及共同回報頻率。 正式環境不會顯示此區塊。
          </p>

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
        </Card>
      )}
    </main>
  );
}

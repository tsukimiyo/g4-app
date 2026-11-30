"use client";

// owner：A（W1）
// STEP 15：手動草稿與原本 Mock 分工。
// STEP 16：逐字稿分工草稿交接。
// STEP 17：草稿自動儲存及正式送出確認。

import { BackToProject } from "@/components/division/BackToProject";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useRef, useState } from "react";

import { Button, Banner } from "@/components/ui";

import { DivisionEditor, type DivisionEditorProps } from "@/components/division/DivisionEditor";

import {
  loadManualProject,
  loadSavedDraft,
  readDemoManualTasks,
  saveManualDraft,
  writeDemoManualTasks,
  type ManualProject,
} from "@/components/division/manual-draft";

import {
  readDemoTranscriptTasks,
  writeDemoTranscriptTasks,
} from "@/components/division/speaker-mapping";

import {
  readDemoConfirmationTasks,
  writeDemoConfirmationTasks,
} from "@/components/division/demo-confirmation";

import { useDraftAutosave, type AutosaveStatus } from "@/components/division/useDraftAutosave";

import { DraftSubmitError, submitDivisionDraft } from "@/components/division/submit-draft";

import { DraftWithWarnings, type DivisionWarning, type DraftTask } from "@/lib/schemas/division";

import { validateDivision } from "@/lib/rules/validate-division";

import { todayInTaipei } from "@/lib/time";
import { createClient } from "@/lib/supabase/client";
import type { DivisionDraft } from "@/lib/schemas/division";

import mockDraftJson from "@/mocks/division-draft.json";

const initialData = DraftWithWarnings.parse(mockDraftJson);

// ======================================================
// 資料型別
// ======================================================

type LoadedDivision = {
  project: ManualProject;
  tasks: DraftTask[];
  draftId: string | null;
  isDemo: boolean;
  isManual: boolean;
  isTranscriptDemo: boolean;
  locked: boolean;
  messagesByIdx?: DivisionEditorProps["messagesByIdx"];
  evidenceError?: string;
};

// 只讀取目前草稿引用的訊息；資料庫的 idx 不重新編號。
async function loadDraftEvidence(draft: DivisionDraft): Promise<{
  messagesByIdx: NonNullable<DivisionEditorProps["messagesByIdx"]>;
  evidenceError?: string;
}> {
  const messagesByIdx: NonNullable<DivisionEditorProps["messagesByIdx"]> = new Map();
  const indices = [...new Set(draft.tasks.flatMap((task) => task.evidence))];

  if (indices.length === 0) return { messagesByIdx };
  if (!draft.importId) {
    return { messagesByIdx, evidenceError: "這份草稿缺少逐字稿匯入編號，無法顯示依據。" };
  }

  try {
    const db = createClient();
    const { data: imported, error: importError } = await db
      .from("transcript_imports")
      .select("id")
      .eq("id", draft.importId)
      .eq("project_id", draft.projectId)
      .maybeSingle();

    if (importError || !imported) throw new Error("無法讀取逐字稿匯入紀錄。");

    for (let start = 0; start < indices.length; start += 100) {
      const { data, error } = await db
        .from("transcript_messages")
        .select("idx,speaker_raw,time,text")
        .eq("import_id", draft.importId)
        .in("idx", indices.slice(start, start + 100));

      if (error) throw error;
      for (const message of data ?? []) {
        messagesByIdx.set(message.idx, {
          speakerRaw: message.speaker_raw,
          time: message.time,
          text: message.text,
        });
      }
    }

    const missing = indices.filter((idx) => !messagesByIdx.has(idx)).length;
    return {
      messagesByIdx,
      ...(missing > 0 ? { evidenceError: `有 ${missing} 則依據訊息目前無法取得。` } : {}),
    };
  } catch {
    return { messagesByIdx, evidenceError: "部分或全部逐字稿依據讀取失敗，請重新整理後再試。" };
  }
}

// ======================================================
// 載入分工草稿
// ======================================================

async function loadDivision(
  pid: string,
  source: string | undefined,
  draftId: string | undefined,
): Promise<LoadedDivision> {
  if (pid === "demo") {
    const project = await loadManualProject(pid);

    const isManual = source === "manual";

    const isTranscriptDemo = source === "txt";

    let tasks: DraftTask[];

    if (isManual) {
      tasks = readDemoManualTasks();
    } else if (isTranscriptDemo) {
      if (!draftId) {
        throw new Error("未指定逐字稿分工草稿，請重新匯入。");
      }

      tasks = readDemoTranscriptTasks(draftId);
    } else if (source === "mock") {
      tasks = readDemoConfirmationTasks() ?? initialData.draft.tasks;
    } else {
      tasks = initialData.draft.tasks;
    }

    return {
      project,
      tasks,
      draftId: isTranscriptDemo ? (draftId ?? null) : null,
      isDemo: true,
      isManual,
      isTranscriptDemo,
      locked: false,
    };
  }

  // 正式模式

  if (!draftId) {
    throw new Error("未指定草稿，請先從初始分工建立草稿。");
  }

  const [project, draft] = await Promise.all([
    loadManualProject(pid),
    loadSavedDraft(pid, draftId),
  ]);

  const evidence = await loadDraftEvidence(draft);

  return {
    ...evidence,
    project,
    tasks: draft.tasks,
    draftId: draft.id,
    isDemo: false,
    isManual: draft.source === "manual",
    isTranscriptDemo: false,
    locked: draft.status !== "draft",
  };
}

// ======================================================
// 頁面入口
// ======================================================

export default function Page({
  params,
  searchParams,
}: {
  params: Promise<{ pid: string }>;

  searchParams: Promise<{
    source?: string | string[];
    draftId?: string | string[];
  }>;
}) {
  const { pid } = use(params);

  const query = use(searchParams);

  const source = typeof query.source === "string" ? query.source : undefined;

  const draftId = typeof query.draftId === "string" ? query.draftId : undefined;

  return (
    <DivisionLoader
      key={`${pid}:${source ?? ""}:${draftId ?? ""}`}
      pid={pid}
      source={source}
      draftId={draftId}
    />
  );
}

// ======================================================
// 草稿載入
// ======================================================

function DivisionLoader({
  pid,
  source,
  draftId,
}: {
  pid: string;
  source: string | undefined;
  draftId: string | undefined;
}) {
  const [data, setData] = useState<LoadedDivision | null>(null);

  const [error, setError] = useState("");

  const [loading, setLoading] = useState(true);

  const [loadVersion, setLoadVersion] = useState(0);

  const basePath = `/p/${encodeURIComponent(pid)}/division`;

  useEffect(() => {
    let cancelled = false;

    void loadDivision(pid, source, draftId)
      .then((result) => {
        if (cancelled) return;

        setData(result);
        setError("");
      })
      .catch((err: unknown) => {
        if (cancelled) return;

        setError(err instanceof Error ? err.message : "無法讀取分工草稿。");
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [pid, source, draftId, loadVersion]);

  // Loading

  if (loading) {
    return (
      <main className="mx-auto w-full max-w-[480px] space-y-4 px-4 py-5 text-ink">
        <h1 className="text-2xl font-semibold">分工調整</h1>

        <p role="status" className="text-sm text-ink-muted">
          正在載入分工草稿…
        </p>
      </main>
    );
  }

  // 載入失敗

  if (error || !data) {
    return (
      <main className="mx-auto w-full max-w-[480px] space-y-4 px-4 py-5 text-ink">
        <h1 className="text-2xl font-semibold">分工調整</h1>

        <Banner tone="danger" title="無法讀取分工草稿">
          {error || "找不到分工草稿。"}
        </Banner>

        <Button
          block
          variant="ghost"
          onClick={() => {
            setLoading(true);
            setError("");

            setLoadVersion((previous) => previous + 1);
          }}
        >
          重新載入
        </Button>

        <Link
          href={source === "manual" ? `${basePath}/manual` : `${basePath}/import`}
          className="text-sm text-ink-muted underline"
        >
          返回分工來源
        </Link>
      </main>
    );
  }

  return <DivisionPage key={loadVersion} data={data} pid={pid} />;
}

// ======================================================
// 自動儲存狀態文字
// ======================================================

function autosaveLabel(status: AutosaveStatus): string {
  switch (status) {
    case "pending":
      return "等待自動儲存…";

    case "saving":
      return "正在儲存草稿…";

    case "saved":
      return "所有修改已自動儲存";

    case "error":
      return "草稿儲存失敗";

    default:
      return "目前沒有未儲存的修改";
  }
}

// ======================================================
// 需要重新載入的送出錯誤
// ======================================================

function requiresReload(code: string): boolean {
  return [
    "NETWORK_ERROR",
    "INVALID_RESPONSE",
    "INVALID_CONFIRM_STATUS",
    "DRAFT_LOCKED",
    "DRAFT_CHANGED",
    "DRAFT_OUTDATED",
    "DRAFT_NOT_FOUND",
    "SUBMIT_FAILED",
  ].includes(code);
}

// ======================================================
// 分工調整頁
// ======================================================

function DivisionPage({ data, pid }: { data: LoadedDivision; pid: string }) {
  const router = useRouter();

  const { project, isDemo, isManual, isTranscriptDemo, draftId, locked } = data;

  const members = project.members;

  const finalDeadline = project.finalDeadline;

  const basePath = `/p/${encodeURIComponent(pid)}/division`;

  // 目前任務

  const [tasks, setTasks] = useState<DraftTask[]>(data.tasks);

  // 送出狀態

  const [submitted, setSubmitted] = useState(false);

  const [submitting, setSubmitting] = useState(false);

  const [submitError, setSubmitError] = useState("");

  const [submitWarnings, setSubmitWarnings] = useState<DivisionWarning[]>([]);

  const [reloadRequired, setReloadRequired] = useState(false);

  const submittingRef = useRef(false);

  // 重設 DivisionEditor

  const [resetVersion, setResetVersion] = useState(0);

  // 正式草稿與有本機暫存的 Mock 草稿
  // 才啟用自動儲存。

  const supportsAutosave = !isDemo || isManual || isTranscriptDemo;

  const autosaveEnabled =
    supportsAutosave && !locked && !submitted && !submitting && !reloadRequired;

  // ====================================================
  // 儲存草稿
  // ====================================================

  async function persistTasks(snapshot: DraftTask[]): Promise<DraftTask[]> {
    if (locked || submitted || submittingRef.current || reloadRequired) {
      throw new Error("目前草稿無法儲存，請確認草稿狀態。");
    }

    if (isDemo && isManual) {
      writeDemoManualTasks(snapshot);

      return snapshot;
    }

    if (isDemo && isTranscriptDemo && draftId) {
      writeDemoTranscriptTasks(draftId, snapshot);

      return snapshot;
    }

    if (!isDemo && draftId) {
      const result = await saveManualDraft(draftId, snapshot);

      return result.draft.tasks;
    }

    throw new Error("目前沒有可儲存的草稿。");
  }

  // ====================================================
  // 自動儲存 Hook
  // ====================================================

  const autosave = useDraftAutosave({
    tasks,

    initialTasks: data.tasks,

    enabled: autosaveEnabled,

    save: persistTasks,
  });

  const today = todayInTaipei();

  // 使用 D 的正式驗證函數

  const warnings = validateDivision({
    tasks,
    members,
    finalDeadline,
    today,
  });

  // 顯示後端額外回傳的警告。
  // 避免同一項警告重複出現。

  const displayedWarnings = [
    ...warnings,

    ...submitWarnings.filter(
      (warning) =>
        !warnings.some((existing) => JSON.stringify(existing) === JSON.stringify(warning)),
    ),
  ];

  // ====================================================
  // 送出條件
  // ====================================================

  const canSubmit =
    tasks.length > 0 &&
    members.length > 0 &&
    displayedWarnings.length === 0 &&
    !locked &&
    !submitted &&
    !submitting &&
    !reloadRequired &&
    (isDemo || Boolean(draftId)) &&
    (!supportsAutosave || !autosave.hasUnsavedChanges);

  // ====================================================
  // 修改任務
  // ====================================================

  function handleTasksChange(nextTasks: DraftTask[]) {
    if (locked || submitted || submittingRef.current || reloadRequired) {
      return;
    }

    setTasks(nextTasks);

    // 任務已變更，後端舊警告需重新計算。

    setSubmitWarnings([]);
    setSubmitError("");
  }

  // ====================================================
  // 送出全組確認
  // ====================================================

  async function handleSubmit() {
    if (!canSubmit || submittingRef.current) {
      return;
    }

    // 重新檢查最新分工及日期。

    const latestWarnings = validateDivision({
      tasks,
      members,
      finalDeadline,
      today: todayInTaipei(),
    });

    if (latestWarnings.length > 0) {
      setTasks([...tasks]);

      return;
    }

    // 尚未儲存完成，不允許送出。

    if (supportsAutosave && autosave.hasUnsavedChanges) {
      setSubmitError("請先等待草稿儲存完成。");

      return;
    }

    const confirmed = window.confirm(
      isDemo ? "確定模擬送出全組確認？" : "確定送出全組確認？送出後這份分工草稿將無法直接修改。",
    );

    if (!confirmed) {
      return;
    }

    // Mock 不呼叫正式 API。

    if (isDemo) {
      try {
        if (isManual) {
          writeDemoManualTasks(tasks);
        } else if (isTranscriptDemo && draftId) {
          writeDemoTranscriptTasks(draftId, tasks);
        } else {
          writeDemoConfirmationTasks(tasks);
        }
        setSubmitError("");
        setSubmitWarnings([]);
        setSubmitted(true);
      } catch {
        setSubmitError("無法保存模擬確認資料，請重新嘗試。");
      }
      return;
    }

    // 正式模式必須有草稿 ID。

    if (!draftId) {
      setSubmitError("找不到草稿編號，請重新載入。");

      return;
    }

    submittingRef.current = true;

    setSubmitting(true);

    setSubmitError("");
    setSubmitWarnings([]);

    try {
      // C 負責的正式送出 API。

      await submitDivisionDraft(draftId);

      // 已送出成功，停止編輯及自動儲存。

      setSubmitted(true);

      // STEP 18 將接手正式確認頁。

      router.push(`${basePath}/confirm?draftId=${encodeURIComponent(draftId)}`);
    } catch (error) {
      if (error instanceof DraftSubmitError) {
        setSubmitError(error.message);

        setSubmitWarnings(error.warnings);

        if (requiresReload(error.code)) {
          setReloadRequired(true);
        }
      } else {
        setSubmitError("無法確認草稿是否已成功送出，請重新載入草稿。");

        setReloadRequired(true);
      }
    } finally {
      submittingRef.current = false;

      setSubmitting(false);
    }
  }

  // ====================================================
  // 手動立即儲存
  // ====================================================

  async function handleSave() {
    if (!autosaveEnabled || autosave.saving || submittingRef.current) {
      return;
    }

    if (autosave.error) {
      await autosave.retry();

      return;
    }

    await autosave.saveNow();
  }

  // ====================================================
  // 返回頁面前確認
  // ====================================================

  function canLeavePage(): boolean {
    if (submittingRef.current) {
      window.alert("目前正在送出確認，請稍後再返回。");

      return false;
    }

    if (!supportsAutosave) {
      return true;
    }

    if (autosave.saving) {
      window.alert("草稿正在儲存，請稍後再返回。");

      return false;
    }

    if (autosave.hasUnsavedChanges) {
      return window.confirm("尚有未儲存或儲存失敗的修改，確定返回？");
    }

    return true;
  }

  // ====================================================
  // 重新載入草稿
  // ====================================================

  function handleReload() {
    if (submittingRef.current || autosave.saving) {
      return;
    }

    if (autosave.hasUnsavedChanges) {
      const confirmed = window.confirm("重新載入將放棄尚未成功儲存的修改，確定繼續？");

      if (!confirmed) {
        return;
      }
    }

    window.location.reload();
  }

  // ====================================================
  // 重設 Mock 草稿
  // ====================================================

  function handleReset() {
    if (!isDemo || autosave.saving || submittingRef.current) {
      return;
    }

    if (autosave.hasUnsavedChanges) {
      const confirmed = window.confirm("確定放棄目前尚未儲存的修改？");

      if (!confirmed) {
        return;
      }
    }

    setTasks(supportsAutosave ? autosave.savedTasks : data.tasks);

    setSubmitted(false);

    setSubmitError("");
    setSubmitWarnings([]);
    setReloadRequired(false);

    setResetVersion((previous) => previous + 1);
  }

  // ====================================================
  // 儲存狀態樣式
  // ====================================================

  const saveStatusClass =
    autosave.status === "error"
      ? "text-danger"
      : autosave.status === "saved"
        ? "text-ok"
        : autosave.status === "pending"
          ? "text-warn"
          : "text-ink-muted";

  const readOnly = submitted || locked || submitting || reloadRequired;

  const confirmQuery = new URLSearchParams();
  if (isDemo) {
    confirmQuery.set("source", isManual ? "manual" : isTranscriptDemo ? "txt" : "mock");
  }
  if (draftId) {
    confirmQuery.set("draftId", draftId);
  }
  const confirmPath = confirmQuery.size
    ? `${basePath}/confirm?${confirmQuery.toString()}`
    : `${basePath}/confirm`;

  // ====================================================
  // 頁面
  // ====================================================

  return (
    <main className="mx-auto w-full max-w-[480px] space-y-4 px-4 py-5 text-ink">
      <BackToProject pid={pid} canLeave={canLeavePage} />
      {/* 頁面標題 */}

      <header className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">分工調整</h1>

          <span className="shrink-0 rounded-md bg-surface-muted px-2 py-1 text-xs text-ink-muted">
            {isDemo ? "Mock 模式" : "正式草稿"}
          </span>
        </div>

        <p className="text-sm text-ink-muted">
          {submitting
            ? "正在送出全組確認"
            : submitted
              ? isDemo
                ? "已模擬送出確認"
                : "已送出全組確認"
              : locked
                ? "草稿已鎖定"
                : reloadRequired
                  ? "請重新載入草稿"
                  : "初步分工｜尚未確認"}
        </p>

        {isManual && <p className="text-xs text-ink-muted">來源：手動輸入分工</p>}

        {isTranscriptDemo && <p className="text-xs text-ink-muted">來源：逐字稿 Mock 模擬分工</p>}

        {!isDemo && !isManual && <p className="text-xs text-ink-muted">來源：逐字稿</p>}

        {autosaveEnabled && (
          <p role="status" aria-live="polite" className={`text-xs ${saveStatusClass}`}>
            {autosave.status === "saved" ? "✓ " : ""}

            {autosaveLabel(autosave.status)}
          </p>
        )}
      </header>

      <div className="border-t border-line" />

      {/* 返回手動輸入 */}

      {isManual && isDemo && (
        <Link
          href={`${basePath}/manual`}
          onClick={(event) => {
            if (!canLeavePage()) {
              event.preventDefault();
            }
          }}
          className="inline-block text-sm text-ink-muted underline"
        >
          ← 返回手動輸入
        </Link>
      )}

      {/* 返回發言者對應 */}

      {isTranscriptDemo && draftId && (
        <Link
          href={`${basePath}/speakers?importId=${encodeURIComponent(draftId)}`}
          onClick={(event) => {
            if (!canLeavePage()) {
              event.preventDefault();
            }
          }}
          className="inline-block text-sm text-ink-muted underline"
        >
          ← 返回發言者對應
        </Link>
      )}

      {/* Mock 提示 */}

      {isTranscriptDemo && (
        <Banner tone="warn" title="逐字稿 Mock 測試">
          目前任務為模擬資料， 並非 AI 真實抽取結果。
        </Banner>
      )}

      {/* Agent 開場訊息 */}

      <section aria-label="Agent 分工說明" className="flex items-start gap-2">
        <div
          aria-hidden="true"
          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-ink text-sm font-semibold text-white"
        >
          A
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-sm font-medium">Agent</p>

          <div className="rounded-xl border border-line bg-surface p-3 text-sm leading-relaxed">
            {submitting ? (
              <p>正在送出全組確認， 請勿重複操作。</p>
            ) : submitted ? (
              <p>{isDemo ? "分工已完成模擬送出。" : "分工已成功送出，請前往全組確認頁。"}</p>
            ) : locked ? (
              <p>這份草稿已鎖定， 無法直接修改。</p>
            ) : reloadRequired ? (
              <p>目前草稿狀態需要重新確認， 請重新載入頁面。</p>
            ) : (
              <p>
                {isTranscriptDemo
                  ? `已產生 ${tasks.length} 項模擬任務。`
                  : `已整理出 ${tasks.length} 項任務。`}

                {displayedWarnings.length > 0
                  ? "請確認負責人與截止日期，處理所有分工警告後即可送出全組確認。"
                  : "目前分工沒有警告。"}
              </p>
            )}
          </div>
        </div>
      </section>

      {data.evidenceError && (
        <Banner tone="warn" title="逐字稿依據未完整載入">
          {data.evidenceError} 不影響分工調整與儲存。
        </Banner>
      )}

      {/* 既有 DivisionEditor */}

      <DivisionEditor
        key={resetVersion}
        tasks={tasks}
        members={members}
        warnings={displayedWarnings}
        messagesByIdx={data.messagesByIdx}
        onChange={handleTasksChange}
        readOnly={readOnly}
      />

      {/* 送出成功 */}

      {submitted && (
        <section role="status" className="space-y-3 rounded-xl border border-ok bg-ok/10 p-4">
          <p className="text-sm font-semibold text-ok">
            {isDemo ? "✓ Mock 測試：分工已送出確認" : "✓ 分工已成功送出全組確認"}
          </p>

          {isDemo ? (
            <>
              <p className="text-xs leading-relaxed text-ink-muted">
                目前僅模擬前端送出成功， 沒有呼叫正式送出 API。
              </p>

              <Button block onClick={() => router.push(confirmPath)}>
                前往全組確認
              </Button>
              <Button block variant="ghost" onClick={() => setSubmitted(false)}>
                返回修改分工
              </Button>
            </>
          ) : (
            <Button
              block
              onClick={() => {
                router.push(confirmPath);
              }}
            >
              前往全組確認
            </Button>
          )}
        </section>
      )}

      {/* 已鎖定的正式草稿 */}

      {locked && !isDemo && (
        <section className="space-y-3 border-t border-line pt-4">
          <Banner tone="warn" title="草稿已鎖定">
            此草稿目前無法直接編輯， 請前往全組確認頁查看狀態。
          </Banner>

          <Button
            block
            onClick={() => {
              router.push(confirmPath);
            }}
          >
            查看全組確認
          </Button>
        </section>
      )}

      {/* 儲存及送出操作 */}

      {!submitted && !locked && (
        <section className="space-y-3 border-t border-line pt-4">
          {/* 自動儲存區域 */}

          {supportsAutosave && !reloadRequired && (
            <section
              aria-label="草稿儲存狀態"
              className="space-y-3 rounded-xl border border-line bg-surface p-3"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium">自動儲存</p>

                  <span className="rounded-md bg-surface-muted px-2 py-1 text-xs text-ok">
                    {submitting ? "已暫停" : "已啟用"}
                  </span>
                </div>

                <p role="status" aria-live="polite" className={`text-sm ${saveStatusClass}`}>
                  {submitting ? "草稿已儲存，正在送出確認。" : autosaveLabel(autosave.status)}
                </p>

                <p className="text-xs leading-relaxed text-ink-muted">
                  修改任務後將自動儲存， 不需要每次手動按下儲存。
                </p>

                {autosave.lastSavedAt !== null && (
                  <p className="text-xs text-ink-muted">
                    最後儲存：
                    {new Intl.DateTimeFormat("zh-TW", {
                      timeZone: "Asia/Taipei",
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                      hourCycle: "h23",
                    }).format(autosave.lastSavedAt)}
                  </p>
                )}
              </div>

              {/* 儲存失敗 */}

              {autosave.error && (
                <div role="alert">
                  <Banner tone="danger" title="儲存失敗">
                    <p>{autosave.error}</p>

                    <p className="mt-1 text-xs">目前修改仍保留在頁面中， 請重新嘗試儲存。</p>
                  </Banner>
                </div>
              )}

              {/* 手動立即儲存／重試 */}

              <Button
                block
                variant="ghost"
                loading={autosave.saving}
                disabled={submitting || autosave.saving || !autosave.hasUnsavedChanges}
                onClick={() => {
                  void handleSave();
                }}
              >
                {autosave.saving ? "正在儲存…" : autosave.error ? "重新儲存" : "立即儲存草稿"}
              </Button>
            </section>
          )}

          {/* 正式送出錯誤 */}

          {submitError && (
            <div role="alert">
              <Banner tone="danger" title="無法完成送出確認">
                {submitError}
              </Banner>
            </div>
          )}

          {/* 草稿狀態不確定時禁止再次送出 */}

          {reloadRequired && (
            <Button block variant="ghost" disabled={submitting} onClick={handleReload}>
              重新載入草稿
            </Button>
          )}

          {/* 送出前檢查 */}

          {!canSubmit && !submitting && (
            <p aria-live="polite" className="text-center text-xs text-ink-muted">
              {reloadRequired
                ? "請先重新載入確認草稿狀態。"
                : displayedWarnings.length > 0
                  ? `尚有 ${displayedWarnings.length} 則警告，請先完成分工調整。`
                  : autosave.error
                    ? "請先完成草稿儲存。"
                    : supportsAutosave && autosave.hasUnsavedChanges
                      ? "請等待草稿儲存完成。"
                      : "請至少建立一項任務並確認組員資料。"}
            </p>
          )}

          {/* 正式送出確認 */}

          <Button
            block
            loading={submitting}
            disabled={!canSubmit}
            onClick={() => {
              void handleSubmit();
            }}
          >
            {submitting ? "正在送出全組確認…" : "送出全組確認"}
          </Button>

          <p className="text-center text-xs leading-relaxed text-ink-muted">
            {isDemo
              ? "目前為 Mock 測試，不會呼叫正式送出 API。"
              : "送出後草稿將鎖定，並進入全組確認流程。"}
          </p>
        </section>
      )}

      {/* Mock 開發工具 */}

      {isDemo && (
        <section className="space-y-2 rounded-xl border border-dashed border-line bg-surface-muted p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-ink-muted">開發測試工具</p>

            <Button
              size="sm"
              variant="ghost"
              disabled={autosave.saving || submitting}
              onClick={handleReset}
            >
              {supportsAutosave ? "恢復上次儲存" : "重設假資料"}
            </Button>
          </div>

          <p className="text-xs leading-relaxed text-ink-muted">
            {isManual
              ? "目前使用本機手動分工資料，修改後自動暫存，未寫入 Supabase。"
              : isTranscriptDemo
                ? "目前使用逐字稿模擬任務，修改後自動暫存，未實際呼叫 AI 或寫入 Supabase。"
                : "目前使用固定 Mock JSON，未啟用自動儲存，重新整理頁面會恢復初始資料。"}
          </p>

          <p className="text-xs text-ink-muted">驗證方式：正式共用 validateDivision()</p>

          <p className="text-xs text-ink-muted">
            任務：{tasks.length} 項{" · "}
            組員：{members.length} 位{" · "}
            警告：{displayedWarnings.length} 則
          </p>

          <p className="text-xs text-ink-muted">
            專題最終截止日：
            {finalDeadline}
          </p>
        </section>
      )}
    </main>
  );
}

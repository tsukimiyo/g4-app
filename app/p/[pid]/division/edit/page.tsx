"use client";

// owner：A（W1）
// STEP 15：手動草稿與原本 Mock 分工。
// STEP 16：逐字稿分工草稿交接。
// STEP 17：正式自動儲存及送出確認。

import Link from "next/link";
import { use, useEffect, useRef, useState } from "react";

import { Button, Banner } from "@/components/ui";

import { DivisionEditor } from "@/components/division/DivisionEditor";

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

import { DraftWithWarnings, type DraftTask } from "@/lib/schemas/division";

import { validateDivision } from "@/lib/rules/validate-division";

import { todayInTaipei } from "@/lib/time";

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
};

// ======================================================
// 載入分工草稿
// ======================================================

async function loadDivision(
  pid: string,
  source: string | undefined,
  draftId: string | undefined,
): Promise<LoadedDivision> {
  // Mock 模式

  if (pid === "demo") {
    const project = await loadManualProject(pid);

    const isManual = source === "manual";

    const isTranscriptDemo = source === "txt";

    let tasks: DraftTask[];

    if (isManual) {
      // STEP 15：手動分工草稿。

      tasks = readDemoManualTasks();
    } else if (isTranscriptDemo) {
      // STEP 16：逐字稿 Mock 草稿。

      if (!draftId) {
        throw new Error("未指定逐字稿分工草稿，請重新匯入。");
      }

      tasks = readDemoTranscriptTasks(draftId);
    } else {
      // 原本的 Mock JSON 測試資料。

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

  return {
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

  return <DivisionPage data={data} pid={pid} />;
}

// ======================================================
// 分工調整頁
// ======================================================

function DivisionPage({ data, pid }: { data: LoadedDivision; pid: string }) {
  const { project, isDemo, isManual, isTranscriptDemo, draftId, locked } = data;

  const members = project.members;

  const finalDeadline = project.finalDeadline;

  const basePath = `/p/${encodeURIComponent(pid)}/division`;

  // 任務資料

  const [tasks, setTasks] = useState<DraftTask[]>(data.tasks);

  const [savedTasks, setSavedTasks] = useState<DraftTask[]>(data.tasks);

  // Mock 送出確認

  const [submitted, setSubmitted] = useState(false);

  // 重設 DivisionEditor

  const [resetVersion, setResetVersion] = useState(0);

  // 手動儲存

  const [saving, setSaving] = useState(false);

  const [saveError, setSaveError] = useState("");

  const [saveMessage, setSaveMessage] = useState("");

  const savingRef = useRef(false);

  const dirty = JSON.stringify(tasks) !== JSON.stringify(savedTasks);

  const today = todayInTaipei();

  // 使用 D 的正式驗證函數

  const warnings = validateDivision({
    tasks,
    members,
    finalDeadline,
    today,
  });

  const canSubmit =
    tasks.length > 0 && members.length > 0 && warnings.length === 0 && !locked && !saving;

  // ====================================================
  // 修改任務
  // ====================================================

  function handleTasksChange(nextTasks: DraftTask[]) {
    if (locked || savingRef.current) {
      return;
    }

    setTasks(nextTasks);

    setSubmitted(false);
    setSaveMessage("");
    setSaveError("");
  }

  // ====================================================
  // Mock 送出確認
  // 正式 API 留至 STEP 17
  // ====================================================

  function handleSubmit() {
    if (!isDemo || !canSubmit || submitted) {
      return;
    }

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

    setSubmitted(true);
  }

  // ====================================================
  // 儲存草稿
  // ====================================================

  async function handleSave() {
    if (locked || savingRef.current || !dirty) {
      return;
    }

    savingRef.current = true;

    setSaving(true);
    setSaveError("");
    setSaveMessage("");

    try {
      if (isDemo && isManual) {
        // STEP 15 手動草稿

        writeDemoManualTasks(tasks);

        setSavedTasks(tasks);

        setSaveMessage("Mock 手動分工已暫存。");
      } else if (isDemo && isTranscriptDemo && draftId) {
        // STEP 16 逐字稿草稿

        writeDemoTranscriptTasks(draftId, tasks);

        setSavedTasks(tasks);

        setSaveMessage("Mock 逐字稿分工已暫存。");
      } else if (!isDemo && draftId) {
        // 正式草稿

        const result = await saveManualDraft(draftId, tasks);

        setTasks(result.draft.tasks);

        setSavedTasks(result.draft.tasks);

        setSaveMessage("草稿已儲存，尚未送出全組確認。");
      }
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "草稿儲存失敗。");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  // ====================================================
  // 重設 Mock 草稿
  // ====================================================

  function handleReset() {
    if (!isDemo || saving) {
      return;
    }

    setTasks(data.tasks);
    setSubmitted(false);
    setSaveError("");
    setSaveMessage("");

    setResetVersion((previous) => previous + 1);
  }

  // ====================================================
  // 頁面
  // ====================================================

  return (
    <main className="mx-auto w-full max-w-[480px] space-y-4 px-4 py-5 text-ink">
      {/* 頁面標題 */}

      <header className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">分工調整</h1>

          <span className="shrink-0 rounded-md bg-surface-muted px-2 py-1 text-xs text-ink-muted">
            {isDemo ? "Mock 模式" : "正式草稿"}
          </span>
        </div>

        <p className="text-sm text-ink-muted">
          {submitted ? "已模擬送出確認" : locked ? "草稿已鎖定" : "初步分工｜尚未確認"}
        </p>

        {isManual && <p className="text-xs text-ink-muted">來源：手動輸入分工</p>}

        {isTranscriptDemo && <p className="text-xs text-ink-muted">來源：逐字稿 Mock 模擬分工</p>}

        {!isDemo && !isManual && <p className="text-xs text-ink-muted">來源：逐字稿</p>}
      </header>

      <div className="border-t border-line" />

      {/* 返回手動分工 */}

      {isManual && isDemo && (
        <Link
          href={`${basePath}/manual`}
          onClick={(event) => {
            if (saving || (dirty && !window.confirm("尚有未暫存的修改，確定返回？"))) {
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
            if (saving || (dirty && !window.confirm("尚有未暫存的修改，確定返回？"))) {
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
          目前任務為模擬資料，並非 AI 真實抽取結果。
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
            {submitted ? (
              <p>分工已完成模擬送出。 正式的全組確認流程將在 API 串接完成後啟用。</p>
            ) : locked ? (
              <p>這份草稿已無法編輯。</p>
            ) : (
              <p>
                {isTranscriptDemo
                  ? `已產生 ${tasks.length} 項模擬任務。`
                  : `已整理出 ${tasks.length} 項任務。`}

                {warnings.length > 0
                  ? "請確認負責人與截止日期，處理所有分工警告後即可送出全組確認。"
                  : "目前分工沒有警告。"}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* 沿用既有 DivisionEditor */}

      <DivisionEditor
        key={resetVersion}
        tasks={tasks}
        members={members}
        warnings={warnings}
        onChange={handleTasksChange}
        readOnly={submitted || locked || saving}
      />

      {/* Mock 送出確認結果 */}

      {submitted && (
        <section role="status" className="space-y-2 rounded-xl border border-ok bg-ok/10 p-4">
          <p className="text-sm font-semibold text-ok">✓ Mock 測試：分工已送出確認</p>

          <p className="text-xs leading-relaxed text-ink-muted">
            目前僅模擬前端送出成功， 沒有呼叫 API， 也沒有將資料寫入 Supabase。
          </p>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSubmitted(false);
            }}
          >
            返回修改分工
          </Button>
        </section>
      )}

      {/* 儲存與送出操作 */}

      {!submitted && !locked && (
        <section className="space-y-3 border-t border-line pt-4">
          {!canSubmit && (
            <p aria-live="polite" className="text-center text-xs text-ink-muted">
              {warnings.length > 0
                ? `尚有 ${warnings.length} 則警告，請先完成分工調整。`
                : saving
                  ? "正在儲存草稿。"
                  : "請至少建立一項任務並確認組員資料。"}
            </p>
          )}

          {saveError && (
            <div role="alert">
              <Banner tone="danger" title="儲存失敗">
                {saveError}
              </Banner>
            </div>
          )}

          {saveMessage && <Banner tone="ok" title={saveMessage} />}

          {/* 正式及本機草稿儲存 */}

          {(!isDemo || isManual || isTranscriptDemo) && (
            <>
              <Button
                block
                variant="ghost"
                loading={saving}
                disabled={!dirty}
                onClick={() => {
                  void handleSave();
                }}
              >
                {saving
                  ? "正在儲存…"
                  : isTranscriptDemo
                    ? "暫存逐字稿分工"
                    : isDemo
                      ? "暫存手動分工"
                      : "儲存草稿"}
              </Button>

              <p className="text-center text-xs text-ink-muted">
                {dirty ? "有尚未儲存的修改" : "目前沒有未儲存的修改"}
              </p>
            </>
          )}

          <Button block onClick={handleSubmit} disabled={!canSubmit || !isDemo}>
            送出全組確認
          </Button>

          {!isDemo && (
            <p className="text-center text-xs text-ink-muted">
              正式送出與自動儲存功能 將於 STEP 17 啟用。
            </p>
          )}
        </section>
      )}

      {/* 保留 Mock 開發工具 */}

      {isDemo && (
        <section className="space-y-2 rounded-xl border border-dashed border-line bg-surface-muted p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-ink-muted">開發測試工具</p>

            <Button size="sm" variant="ghost" disabled={saving} onClick={handleReset}>
              {isManual ? "重設手動草稿" : isTranscriptDemo ? "重設逐字稿草稿" : "重設假資料"}
            </Button>
          </div>

          <p className="text-xs leading-relaxed text-ink-muted">
            {isManual
              ? "目前使用本機手動分工資料，未寫入 Supabase。"
              : isTranscriptDemo
                ? "目前使用逐字稿模擬任務，未實際呼叫 AI 或寫入 Supabase。"
                : "目前使用本機 Mock JSON，不需要 API Key。重新整理頁面會恢復初始資料。"}
          </p>

          <p className="text-xs text-ink-muted">驗證方式：正式共用 validateDivision()</p>

          <p className="text-xs text-ink-muted">
            任務：{tasks.length} 項{" · "}
            組員：{members.length} 位{" · "}
            警告：{warnings.length} 則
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

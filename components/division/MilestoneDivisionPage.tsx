"use client";

// owner: A | Choose a source before acquiring a lease; keep it across draft editing.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AiLabel } from "@/components/ui/AiLabel";
import { Banner, Button, buttonClass, Card, Tag } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import { todayInTaipei } from "@/lib/time";
import { validateDivision } from "@/lib/rules/validate-division";
import { loadMilestones } from "@/components/milestone/milestone-data";
import {
  canDeleteMilestoneTask,
  isMilestoneEnded,
  isMilestoneTaskReadOnly,
  preserveCompletedDeadlines,
} from "./milestone-task-permissions";
import { classifyMilestoneWarnings, type ActiveDeadline } from "./milestone-deadline-warnings";
import { MilestoneChatImport } from "./MilestoneChatImport";
import { MilestoneTranscriptImport } from "./MilestoneTranscriptImport";
import { MilestoneSourceChoices, type NewTaskSource } from "./MilestoneSourceChoices";
import {
  assertImportScope,
  extractMilestoneTranscript,
  mockImportedTasks,
} from "./milestone-transcript";
import type { ImportResult, SpeakerMappingInput } from "@/lib/schemas/api";
import { type DraftTask } from "@/lib/schemas/division";
import type { Week2Draft, Week2DraftWarning } from "@/lib/schemas/week2-division";
import { DivisionEditor, type DivisionEditorProps } from "./DivisionEditor";
import {
  assertUniqueTaskTitle,
  buildManualTask,
  loadManualProject,
  type ManualProject,
} from "./manual-draft";
import { useDraftAutosave } from "./useDraftAutosave";
import { useMilestoneLease } from "./useMilestoneLease";
import {
  activateMilestoneDraft,
  errorMessage,
  milestonePath,
  openMilestoneDraft,
  saveMilestoneDraft,
  Week2ApiError,
} from "./week2-milestone-api";
import {
  activateMockWeek2Draft,
  MockMilestoneInfo,
  openMockWeek2Draft,
  readMockMilestoneContext,
  saveMockWeek2Draft,
} from "./week2-mock-division";

type Props = { pid: string; mid: string; mock: boolean; add: boolean; initialChannelId?: string };
type Context = { milestone: MockMilestoneInfo; project: ManualProject };
const inputClass = "w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm";

async function loadContext(pid: string, mid: string, mock: boolean): Promise<Context> {
  if (mock) return readMockMilestoneContext(mid);
  const db = createClient();
  const [result, project] = await Promise.all([
    db
      .from("milestones")
      .select("id,name,start_date,end_date")
      .eq("project_id", pid)
      .eq("id", mid)
      .maybeSingle(),
    loadManualProject(pid),
  ]);
  if (result.error || !result.data)
    throw new Error("找不到此 Milestone，請確認資料庫已更新及組員權限。");
  return {
    milestone: MockMilestoneInfo.parse({
      id: result.data.id,
      name: result.data.name,
      startDate: result.data.start_date,
      endDate: result.data.end_date,
    }),
    project,
  };
}

export default function MilestoneDivisionPage(props: Props) {
  const { pid, mid, mock } = props;
  const [context, setContext] = useState<Context | null>(null);
  const [source, setSource] = useState<NewTaskSource | null>(
    props.add && props.initialChannelId ? "chat" : null,
  );
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    void loadContext(pid, mid, mock)
      .then((data) => {
        if (!cancelled) setContext(data);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(errorMessage(cause));
      });
    return () => {
      cancelled = true;
    };
  }, [pid, mid, mock]);
  if (!context)
    return (
      <main className="mx-auto max-w-[480px] space-y-4 px-4 py-5">
        <Link href={milestonePath(props)} className="text-sm text-ink-muted">
          ‹ 返回 Milestone
        </Link>
        {error ? (
          <Banner tone="danger" title="無法讀取 Milestone">
            {error}
          </Banner>
        ) : (
          <p role="status" className="text-sm text-ink-muted">
            正在讀取 Milestone…
          </p>
        )}
      </main>
    );
  // Do not acquire a lease or open a draft just to enter a discussion.
  if (props.add && !source)
    return (
      <main className="mx-auto max-w-[480px] space-y-4 px-4 py-5">
        <Link href={milestonePath(props)} className="text-sm text-ink-muted">
          ‹ 返回 Milestone
        </Link>
        <header className="flex items-center justify-between border-b border-line pb-3">
          <div>
            <h1 className="text-2xl font-bold">新增任務</h1>
            <p className="text-xs text-ink-muted">{context.milestone.name}</p>
          </div>
          {mock && <Tag>Mock 模式</Tag>}
        </header>
        <MilestoneSourceChoices
          pid={pid}
          mid={mid}
          milestoneName={context.milestone.name}
          mock={mock}
          onSelect={setSource}
        />
      </main>
    );
  return (
    <LeaseSession
      {...props}
      context={context}
      source={source}
      onBackToSources={() => setSource(null)}
    />
  );
}

function LeaseSession({
  context,
  source,
  onBackToSources,
  ...props
}: Props & {
  context: Context;
  source: NewTaskSource | null;
  onBackToSources: () => void;
}) {
  const { pid, mid, mock, add } = props;
  const base = milestonePath(props);
  const lease = useMilestoneLease(pid, mid, mock, context.project.members[0]?.id ?? "");
  const { getToken, finish, state } = lease;
  const [session, setSession] = useState<{ draft: Week2Draft; active: ActiveDeadline[] } | null>(
    null,
  );
  const [openError, setOpenError] = useState("");
  const [imported, setImported] = useState(false);
  const held = state.kind === "held";
  useEffect(() => {
    if (!held) return;
    let cancelled = false;
    async function open() {
      try {
        const token = getToken();
        if (!token) throw new Error("編輯權已失效。");
        const value = mock
          ? openMockWeek2Draft(mid)
          : (await openMilestoneDraft({ pid, mid }, token)).draft;
        const active = (await loadMilestones(pid)).tasks.filter((task) => task.milestoneId === mid);
        if (!cancelled) setSession({ draft: value, active });
      } catch (cause) {
        if (!cancelled) setOpenError(errorMessage(cause));
      }
    }
    void open();
    return () => {
      cancelled = true;
    };
  }, [held, getToken, pid, mid, mock]);
  if (session)
    return (
      <DraftSession
        key={imported ? session.draft.updatedAt : "initial"}
        {...props}
        add={add && !imported}
        source={imported ? null : source}
        onImported={(draft) => {
          setImported(true);
          setSession((current) => (current ? { ...current, draft } : current));
        }}
        context={context}
        initial={session.draft}
        active={session.active}
        held={held}
        lockMessage={state.kind === "lost" || state.kind === "error" ? state.message : ""}
        getToken={getToken}
        finish={finish}
      />
    );
  return (
    <main className="mx-auto max-w-[480px] space-y-4 px-4 py-5">
      <Link href={base} className="text-sm text-ink-muted">
        ‹ 返回 Milestone
      </Link>
      <h1 className="text-2xl font-bold">{add ? "新增任務" : "分工調整"}</h1>
      {add && (
        <Button block variant="ghost" onClick={onBackToSources}>
          ← 返回來源選擇
        </Button>
      )}
      {state.kind === "blocked" ? (
        <Card className="space-y-2 py-8 text-center">
          <p className="font-bold">{state.editorName} 正在編輯</p>
          <p className="text-sm text-ink-muted">對方離開後將自動進入。</p>
        </Card>
      ) : openError || state.kind === "lost" || state.kind === "error" ? (
        <>
          <Banner tone="danger" title="無法開始編輯">
            {openError || (state.kind === "lost" || state.kind === "error" ? state.message : "")}
          </Banner>
          <Button block onClick={() => window.location.reload()}>
            重新進入
          </Button>
        </>
      ) : (
        <p role="status" className="text-sm text-ink-muted">
          {held ? "正在載入分工草稿…" : "正在取得編輯權…"}
        </p>
      )}
    </main>
  );
}

function DraftSession({
  context,
  initial,
  active,
  held,
  lockMessage,
  getToken,
  finish,
  onImported,
  source,
  ...props
}: Props & {
  context: Context;
  initial: Week2Draft;
  active: ActiveDeadline[];
  held: boolean;
  lockMessage: string;
  getToken: () => string | null;
  finish: () => void;
  onImported: (draft: Week2Draft) => void;
  source: NewTaskSource | null;
}) {
  const { pid, mid, mock, add } = props;
  const router = useRouter();
  const base = milestonePath(props);
  const [stage, setStage] = useState<"source" | NewTaskSource | "edit">(
    add ? (source ?? "source") : "edit",
  );
  const [tasks, setTasks] = useState(() =>
    preserveCompletedDeadlines(
      initial.tasks,
      active,
      isMilestoneEnded(context.milestone.endDate, todayInTaipei()),
    ),
  );
  const revision = useRef(initial);
  const [busy, setBusy] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState("");
  const [reloadRequired, setReloadRequired] = useState(false);
  const [messages, setMessages] = useState<DivisionEditorProps["messagesByIdx"]>();
  const [evidenceError, setEvidenceError] = useState(false);
  const [aiDraftId, setAiDraftId] = useState<string | null>(null);
  useEffect(() => {
    if (mock || initial.importId) return;
    let cancelled = false;
    void (async () => {
      const { data, error } = await createClient()
        .from("events")
        .select("id")
        .eq("project_id", pid)
        .eq("adopted_draft_id", initial.id)
        .limit(1);
      if (!cancelled && !error && data?.length) setAiDraftId(initial.id);
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [mock, pid, initial.id, initial.importId]);
  const [title, setTitle] = useState("");
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [deadline, setDeadline] = useState("");
  const [manualError, setManualError] = useState("");
  const [manualEditingKey, setManualEditingKey] = useState<string | null>(null);
  const [editorPending, setEditorPending] = useState(false);
  const manualPending = Boolean(title.trim() || assigneeIds.length || deadline || manualEditingKey);
  const today = todayInTaipei();
  const { project, milestone } = context;
  const milestoneEnded = isMilestoneEnded(milestone.endDate, today);
  const rawWarnings: Week2DraftWarning[] = validateDivision({
    tasks,
    members: project.members,
    finalDeadline: milestone.endDate,
    today,
  });
  for (const task of tasks)
    if (task.deadline && task.deadline < milestone.startDate)
      rawWarnings.push({ code: "DEADLINE_BEFORE_MILESTONE", taskKey: task.key });
  const { warnings, overdue } = classifyMilestoneWarnings(tasks, active, rawWarnings);
  const blocking = warnings.filter((w) => w.code !== "MEMBER_NO_TASK");

  useEffect(() => {
    if (mock || !initial.importId) return;
    const importId = initial.importId;
    const indexes = [...new Set(initial.tasks.flatMap((t) => t.evidence))];
    let cancelled = false;
    async function loadEvidence() {
      try {
        const db = createClient();
        const map: NonNullable<DivisionEditorProps["messagesByIdx"]> = new Map();
        for (let i = 0; i < indexes.length; i += 100) {
          const { data, error } = await db
            .from("transcript_messages")
            .select("idx,speaker_raw,time,text")
            .eq("import_id", importId)
            .in("idx", indexes.slice(i, i + 100));
          if (error) throw error;
          for (const row of data)
            map.set(row.idx, { speakerRaw: row.speaker_raw, time: row.time, text: row.text });
        }
        if (!cancelled) setMessages(map);
      } catch {
        if (!cancelled) setEvidenceError(true);
      }
    }
    void loadEvidence();
    return () => {
      cancelled = true;
    };
  }, [mock, initial]);

  const save = useCallback(
    async (next: DraftTask[]) => {
      const token = getToken();
      if (!token) throw new Error("編輯權已失效，無法儲存。");
      try {
        const saved = mock
          ? saveMockWeek2Draft(revision.current, next)
          : (await saveMilestoneDraft({ pid, mid }, revision.current, next, token)).draft;
        revision.current = saved;
        return saved.tasks;
      } catch (cause) {
        // Never blindly retry an uncertain revision; reopen and load the server's saved version.
        setReloadRequired(true);
        throw cause;
      }
    },
    [getToken, mock, pid, mid],
  );
  const autosave = useDraftAutosave({
    tasks,
    initialTasks: initial.tasks,
    enabled: held && !busy && !importBusy && !reloadRequired,
    save,
  });
  const readOnly = !held || busy || reloadRequired;
  const unsaved = autosave.hasUnsavedChanges || manualPending || editorPending;
  useEffect(() => {
    if (!unsaved && !busy && !importBusy) return;
    function beforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [unsaved, busy, importBusy]);

  async function importExtract(result: ImportResult, mapping: SpeakerMappingInput) {
    const token = getToken();
    if (!token || !held || reloadRequired || autosave.hasUnsavedChanges)
      throw new Error("請確認編輯權及草稿已儲存。");
    try {
      const before = revision.current;
      const draft = mock
        ? saveMockWeek2Draft(before, [
            ...before.tasks,
            ...mockImportedTasks(mapping, milestone.endDate, before.tasks),
          ])
        : assertImportScope(
            before,
            (await extractMilestoneTranscript(result.importId, token)).draft,
            result.importId,
          );
      if (!getToken()) throw new Error("編輯權已失效，請重新進入確認草稿。");
      onImported(draft);
    } catch (cause) {
      setReloadRequired(true);
      throw cause;
    }
  }

  function resetManual() {
    setTitle("");
    setAssigneeIds([]);
    setDeadline("");
    setManualError("");
    setManualEditingKey(null);
  }

  function addManual() {
    if (readOnly || !getToken()) return;
    try {
      if (deadline < milestone.startDate) throw new Error("截止日不得早於 Milestone 開始日。");
      assertUniqueTaskTitle(title, tasks, manualEditingKey);
      const task = buildManualTask(
        { title, memberIds: assigneeIds, deadline },
        project.members,
        milestone.endDate,
        today,
        manualEditingKey ?? undefined,
      );
      setTasks((previous) =>
        manualEditingKey
          ? previous.map((item) => (item.key === manualEditingKey ? task : item))
          : [...previous, task],
      );
      resetManual();
    } catch (cause) {
      setManualError(errorMessage(cause));
    }
  }

  async function submit() {
    if (
      readOnly ||
      submitting.current ||
      autosave.hasUnsavedChanges ||
      editorPending ||
      !tasks.length ||
      blocking.length
    )
      return;
    const token = getToken();
    if (!token) return;
    if (!window.confirm("送出後分工立即生效，不需全組確認。確定送出？")) return;
    // Recheck after the modal: a lease may have expired while it was open.
    if (getToken() !== token) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const result = mock
        ? { draftId: activateMockWeek2Draft(revision.current).id }
        : await activateMilestoneDraft({ pid, mid }, revision.current, token);
      finish();
      router.replace(`${base}/division/frequency?draftId=${encodeURIComponent(result.draftId)}`);
      router.refresh();
    } catch (cause) {
      if (cause instanceof Week2ApiError && cause.code === "DRAFT_HAS_WARNINGS") {
        setError("目前後端仍可能阻擋組員無工作或既有任務逾期，請待 C、D 更新驗證規則。");
      } else {
        setError(`${errorMessage(cause)} 請返回 Milestone 確認目前狀態，勿重複送出。`);
        setReloadRequired(true);
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <main
      className={
        stage === "transcript" || stage === "chat"
          ? "mx-auto flex min-h-dvh w-full max-w-[480px] flex-col gap-4 px-4 py-5"
          : "mx-auto max-w-[480px] space-y-4 px-4 py-5"
      }
    >
      <Link
        href={base}
        className="text-sm text-ink-muted"
        onClick={(event) => {
          if (
            busy ||
            importBusy ||
            autosave.saving ||
            (unsaved && !window.confirm("尚有未儲存的內容，確定離開？"))
          )
            event.preventDefault();
        }}
      >
        ‹ 返回 Milestone
      </Link>
      <header className="flex items-center justify-between border-b border-line pb-3">
        <div>
          <h1 className="text-2xl font-bold">
            {stage === "source"
              ? "新增任務"
              : stage === "manual"
                ? "手動輸入"
                : stage === "transcript"
                  ? "逐字稿匯入"
                  : stage === "chat"
                    ? "聊天室匯入"
                    : "分工調整"}
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs text-ink-muted">{milestone.name}</p>
            {stage === "edit" && (initial.importId || aiDraftId === initial.id) && (
              <AiLabel mock={mock} />
            )}
          </div>
        </div>
        {mock && <Tag>Mock 模式</Tag>}
      </header>
      {(lockMessage || reloadRequired) && (
        <>
          <Banner tone="danger" title="需要重新進入">
            {lockMessage || "無法確認最新草稿，請重新載入。"}
          </Banner>
          <Button block variant="ghost" onClick={() => window.location.reload()}>
            重新進入
          </Button>
        </>
      )}
      {stage === "source" && (
        <MilestoneSourceChoices
          pid={pid}
          mid={mid}
          milestoneName={milestone.name}
          mock={mock}
          disabled={readOnly}
          unsaved={unsaved}
          onSelect={setStage}
          onBusy={setImportBusy}
        />
      )}
      {stage === "chat" && (
        <MilestoneChatImport
          initialChannelId={props.initialChannelId}
          pid={pid}
          mid={mid}
          mock={mock}
          members={project.members}
          disabled={readOnly || unsaved || autosave.saving}
          getToken={getToken}
          onExtract={importExtract}
          onBack={() => setStage("source")}
          onBusy={setImportBusy}
        />
      )}
      {stage === "transcript" && (
        <MilestoneTranscriptImport
          pid={pid}
          mid={mid}
          mock={mock}
          members={project.members}
          disabled={readOnly || autosave.hasUnsavedChanges}
          getToken={getToken}
          onExtract={importExtract}
          onBack={() => setStage("source")}
          onManual={() => setStage("manual")}
          onBusy={setImportBusy}
        />
      )}
      {stage === "manual" && (
        <>
          <button
            type="button"
            disabled={readOnly}
            className="text-sm text-ink-muted"
            onClick={() => {
              if (!manualPending || window.confirm("尚有未加入的內容，確定返回？")) {
                resetManual();
                setStage("source");
              }
            }}
          >
            ← 返回來源選擇
          </button>
          <Card className="space-y-3">
            <label className="block space-y-1 text-sm">
              任務名稱
              <input
                className={inputClass}
                maxLength={40}
                value={title}
                disabled={readOnly}
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
            <div className="space-y-1">
              <p className="text-sm">負責人</p>
              <div className="flex flex-wrap gap-2">
                {project.members.map((member) => (
                  <Button
                    key={member.id}
                    size="sm"
                    variant={assigneeIds.includes(member.id) ? "primary" : "ghost"}
                    aria-pressed={assigneeIds.includes(member.id)}
                    disabled={readOnly}
                    onClick={() =>
                      setAssigneeIds((previous) =>
                        previous.includes(member.id)
                          ? previous.filter((id) => id !== member.id)
                          : [...previous, member.id],
                      )
                    }
                  >
                    {member.displayName}
                  </Button>
                ))}
              </div>
            </div>
            <label className="block space-y-1 text-sm">
              截止日
              <input
                type="date"
                min={today > milestone.startDate ? today : milestone.startDate}
                max={milestone.endDate}
                className={inputClass}
                value={deadline}
                disabled={readOnly}
                onChange={(event) => setDeadline(event.target.value)}
              />
            </label>
            {manualError && (
              <p role="alert" className="text-sm text-danger">
                {manualError}
              </p>
            )}
            <div className="flex gap-2">
              <Button variant="ghost" disabled={readOnly} onClick={addManual}>
                {manualEditingKey ? "儲存修改" : "＋ 加入"}
              </Button>
              {manualEditingKey && (
                <Button variant="ghost" disabled={readOnly} onClick={resetManual}>
                  取消
                </Button>
              )}
            </div>
          </Card>
          {tasks
            .filter((task) => task.taskId === null)
            .map((task) => (
              <Card key={task.key} className="space-y-2">
                <p className="text-sm font-bold">{task.title}</p>
                <p className="text-xs text-ink-muted">截止 {task.deadline ?? "尚未設定"}</p>
                <p className="text-xs">
                  {task.assignees
                    .map(
                      (a) =>
                        project.members.find((m) => m.id === a.memberId)?.displayName ?? "未知組員",
                    )
                    .join("、")}
                </p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={readOnly || manualPending}
                    onClick={() => {
                      setManualEditingKey(task.key);
                      setTitle(task.title);
                      setAssigneeIds(task.assignees.map((a) => a.memberId));
                      setDeadline(task.deadline ?? "");
                    }}
                  >
                    修改
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={readOnly || manualPending}
                    onClick={() =>
                      setTasks((previous) => previous.filter((item) => item.key !== task.key))
                    }
                  >
                    刪除
                  </Button>
                </div>
              </Card>
            ))}
          <Button
            block
            disabled={readOnly || manualPending || !tasks.length}
            onClick={() => setStage("edit")}
          >
            完成
          </Button>
        </>
      )}
      {stage === "edit" && (
        <>
          {overdue.length > 0 && (
            <Banner tone="warn" title="既有任務已逾期（不影響送出）">
              {overdue.map((task) => task.title).join("、")}
            </Banner>
          )}
          {evidenceError && (
            <p role="status" className="text-xs text-ink-muted">
              部分逐字稿依據無法讀取。
            </p>
          )}
          <DivisionEditor
            tasks={tasks}
            members={project.members}
            warnings={warnings}
            messagesByIdx={messages}
            milestoneScoped
            milestoneEnded={milestoneEnded}
            deadlineRange={{
              min: today > milestone.startDate ? today : milestone.startDate,
              max: milestone.endDate,
            }}
            getMilestoneTaskProgress={(task) =>
              task.taskId === null ? 0 : active.find((item) => item.id === task.taskId)?.progress
            }
            canDeleteMilestoneTask={(task) => canDeleteMilestoneTask(task, active)}
            onPendingChange={setEditorPending}
            readOnly={readOnly}
            onChange={(next) => {
              if (!readOnly && getToken()) {
                const removed = tasks.filter((task) => !next.some((item) => item.key === task.key));
                if (removed.some((task) => !canDeleteMilestoneTask(task, active))) return;
                const protectedTasks = new Map(
                  tasks
                    .filter(
                      (task) =>
                        task.taskId !== null &&
                        isMilestoneTaskReadOnly(
                          active.find((item) => item.id === task.taskId)?.progress,
                          milestoneEnded,
                        ),
                    )
                    .map((task) => [task.key, task]),
                );
                setTasks(
                  preserveCompletedDeadlines(
                    next.map((task) => protectedTasks.get(task.key) ?? task),
                    active,
                    milestoneEnded,
                  ),
                );
              }
            }}
          />
          <Button
            block
            loading={busy}
            disabled={
              readOnly ||
              !tasks.length ||
              blocking.length > 0 ||
              editorPending ||
              autosave.hasUnsavedChanges
            }
            onClick={() => void submit()}
          >
            送出並生效
          </Button>
          {!add && (
            <Link
              href={`${base}/division/edit?mode=add`}
              className={buttonClass({ block: true, variant: "ghost" })}
              onClick={(event) => {
                if (
                  busy ||
                  importBusy ||
                  autosave.saving ||
                  (unsaved && !window.confirm("尚有未儲存的內容，確定離開？"))
                )
                  event.preventDefault();
              }}
            >
              ＋ 新增任務
            </Link>
          )}
        </>
      )}
      {autosave.saving || autosave.dirty ? (
        <p role="status" className="text-center text-xs text-ink-muted">
          {autosave.saving ? "儲存草稿中…" : "草稿尚未儲存"}
        </p>
      ) : null}
      {(error || autosave.error) && (
        <Banner tone="danger" title="操作未完成">
          {error || autosave.error}
        </Banner>
      )}
    </main>
  );
}

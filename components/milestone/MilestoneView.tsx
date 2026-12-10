"use client";

// owner: A | Week 2 Milestone list, creation and detail.
import Link from "next/link";
import { reviewHref } from "@/components/review/mock-review";
import { useRouter } from "next/navigation";
import { useProjectReadRefresh } from "./use-project-read-refresh";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Avatar, Banner, Button, Card, Field, Input, ProgressChip, Tag } from "@/components/ui";
import { CreateMilestoneInput, UpdateMilestoneInput, type Milestone } from "@/lib/schemas/week2";
import { todayInTaipei } from "@/lib/time";
import {
  createMilestone,
  deleteMilestone,
  isMilestoneDemo,
  loadMilestones,
  updateMilestone,
  type MilestoneData,
  type MilestoneTask,
} from "./milestone-data";
import {
  dateLabel,
  milestoneStatus,
  milestoneSummary,
  milestoneProgressColor,
} from "./milestone-summary";
import { Week2DivisionActions } from "./Week2DivisionActions";

function MilestoneCard({
  item,
  tasks,
  base,
  today,
}: {
  item: Milestone;
  tasks: MilestoneTask[];
  base: string;
  today: string;
}) {
  const summary = milestoneSummary(tasks);
  const status = milestoneStatus(item.endDate, summary.done, today);
  return (
    <Link
      href={`${base}/${encodeURIComponent(item.id)}`}
      className="block rounded-card focus-visible:outline-2 focus-visible:outline-brand"
    >
      <Card className="space-y-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <h2 className="min-w-0 break-words text-lg font-bold">{item.name}</h2>
          {status && <Tag tone={summary.done ? "ok" : "danger"}>{status}</Tag>}
        </div>
        <p className="text-sm text-ink-muted">
          {dateLabel(item.startDate)} – {dateLabel(item.endDate)}
        </p>
        <div
          role="progressbar"
          aria-label={`${item.name} 完成比例`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(summary.percent)}
          className="h-1.5 overflow-hidden rounded-full bg-surface-muted"
        >
          <div
            className="h-full"
            style={{
              width: `${summary.percent}%`,
              backgroundColor: milestoneProgressColor(summary.percent),
            }}
          />
        </div>
        <p className="text-xs text-ink-muted">
          {summary.completed}/{summary.total} 項完成
        </p>
      </Card>
    </Link>
  );
}

function MilestoneForm({ pid, base }: { pid: string; base: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    const parsed = CreateMilestoneInput.safeParse({ name, startDate, endDate });
    if (!parsed.success) {
      setFormError("請填寫 1～60 字名稱及有效日期，截止日不得早於開始日。");
      return;
    }
    busy.current = true;
    setSaving(true);
    setFormError("");
    try {
      const milestone = await createMilestone(pid, parsed.data);
      router.replace(`${base}/${encodeURIComponent(milestone.id)}`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "建立失敗，請重新查看列表後再試。");
      busy.current = false;
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-1 flex-col px-5 pt-6">
      <Field label="Milestone 名稱" htmlFor="milestone-name">
        <Input
          id="milestone-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          required
          disabled={saving}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="開始日期" htmlFor="milestone-start">
          <Input
            id="milestone-start"
            type="date"
            className="min-w-0"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            required
            disabled={saving}
          />
        </Field>
        <Field label="截止日期" htmlFor="milestone-end">
          <Input
            id="milestone-end"
            type="date"
            className="min-w-0"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            min={startDate || undefined}
            required
            disabled={saving}
          />
        </Field>
      </div>
      {formError && (
        <Banner tone="danger" title="無法建立">
          {formError}
        </Banner>
      )}
      <div className="mt-auto py-6">
        <Button type="submit" block loading={saving}>
          建立 milestone
        </Button>
      </div>
    </form>
  );
}

/** 12/8：改名稱與起訖日；還沒有任務時可以刪除。截止日提前會把超出的任務截止日改成新的截止日。 */
function MilestoneEditPanel({
  pid,
  milestone,
  tasks,
  onSaved,
  onClose,
}: {
  pid: string;
  milestone: Milestone;
  tasks: MilestoneTask[];
  onSaved: (message: string) => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const [name, setName] = useState(milestone.name);
  const [startDate, setStartDate] = useState(milestone.startDate);
  const [endDate, setEndDate] = useState(milestone.endDate);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const pulled = tasks.filter((task) => task.deadline > endDate).length;

  async function run(work: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setFormError("");
    try {
      await work();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "操作失敗，請再試一次。");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const changes = {
      ...(name.trim() !== milestone.name ? { name } : {}),
      ...(startDate !== milestone.startDate ? { startDate } : {}),
      ...(endDate !== milestone.endDate ? { endDate } : {}),
    };
    if (Object.keys(changes).length === 0) return onClose();
    const parsed = UpdateMilestoneInput.safeParse(changes);
    if (!parsed.success) {
      setFormError("請填寫 1～60 字名稱及有效日期，截止日不得早於開始日。");
      return;
    }
    void run(async () => {
      const result = await updateMilestone(pid, milestone.id, parsed.data);
      onSaved(
        result.clampedTasks > 0
          ? `已儲存，${result.clampedTasks} 項任務的截止日改成 ${dateLabel(result.milestone.endDate)}`
          : "已儲存",
      );
    });
  }

  function remove() {
    if (!window.confirm(`確定刪除「${milestone.name}」？刪除後無法復原。`)) return;
    void run(async () => {
      await deleteMilestone(pid, milestone.id);
      router.replace(`/p/${encodeURIComponent(pid)}/milestones`);
    });
  }

  return (
    <form onSubmit={save} className="space-y-3 border-b border-line bg-surface-muted px-5 py-4">
      <Field label="Milestone 名稱" htmlFor="milestone-edit-name">
        <Input
          id="milestone-edit-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          required
          disabled={saving}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="開始日期" htmlFor="milestone-edit-start">
          <Input
            id="milestone-edit-start"
            type="date"
            className="min-w-0"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            max={endDate || undefined}
            required
            disabled={saving}
          />
        </Field>
        <Field label="截止日期" htmlFor="milestone-edit-end">
          <Input
            id="milestone-edit-end"
            type="date"
            className="min-w-0"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            min={startDate || undefined}
            required
            disabled={saving}
          />
        </Field>
      </div>
      {pulled > 0 && (
        <Banner tone="warn" title={`${pulled} 項任務的截止日會改成 ${dateLabel(endDate)}`} />
      )}
      {formError && (
        <Banner tone="danger" title="無法儲存">
          {formError}
        </Banner>
      )}
      <div className="flex gap-2">
        <Button
          type="button"
          variant="ghost"
          className="flex-1"
          disabled={saving}
          onClick={onClose}
        >
          取消
        </Button>
        <Button type="submit" className="flex-1" loading={saving}>
          儲存
        </Button>
      </div>
      {tasks.length === 0 ? (
        <Button type="button" variant="ghost" block disabled={saving} onClick={remove}>
          <span className="text-danger">刪除這個 Milestone</span>
        </Button>
      ) : (
        <p className="text-xs text-ink-muted">已經有任務的 Milestone 不能刪除。</p>
      )}
    </form>
  );
}

function MilestoneDetail({
  pid,
  milestone,
  tasks,
  members,
  today,
}: {
  pid: string;
  milestone: Milestone;
  tasks: MilestoneTask[];
  members: MilestoneData["members"];
  today: string;
}) {
  return (
    <>
      <div className="flex-1 px-5 py-2">
        {tasks.length === 0 && <p className="py-5 text-sm text-ink-muted">尚未新增任務</p>}
        {tasks.map((task) => (
          <article key={task.id} className="relative space-y-2 border-b border-line py-3">
            {
              <Link
                href={reviewHref(pid, "", "view", task.id)}
                aria-label={`查看 ${task.title} 的回報`}
                className="absolute inset-0 z-10 rounded-md focus-visible:outline-2 focus-visible:outline-brand"
              />
            }
            <div className="flex items-start justify-between gap-2">
              <h2 className="min-w-0 break-words text-base font-bold">{task.title}</h2>
              {task.progress === 100 ? (
                <span className="text-sm text-ink-muted">完工</span>
              ) : (
                <ProgressChip value={task.progress} />
              )}
            </div>
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 flex-wrap gap-x-2 gap-y-1">
                {task.assigneeIds.length === 0 && (
                  <span className="text-xs text-ink-muted">未指派</span>
                )}
                {task.assigneeIds.map((assignee) => {
                  const member = members.find((item) => item.id === assignee);
                  return member ? (
                    <span key={assignee} className="flex items-center gap-1 text-xs text-ink-muted">
                      <Avatar member={member} size="xs" />
                      {member.displayName}
                    </span>
                  ) : (
                    <span key={assignee} className="text-xs text-ink-muted">
                      未知組員
                    </span>
                  );
                })}
              </div>
              <span
                className={`shrink-0 text-xs ${task.progress !== 100 && task.deadline <= today ? "font-bold text-danger" : "text-ink-muted"}`}
              >
                {task.progress !== 100 && task.deadline === today
                  ? "今天截止"
                  : dateLabel(task.deadline)}
              </span>
            </div>
          </article>
        ))}
      </div>
      {/* 12/9：固定在畫面下方（有專題導覽列時停在它上方），不用滑到底 */}
      <footer className="sticky bottom-[var(--project-nav-h,0px)] z-10 border-t border-line bg-surface px-5 py-3">
        <Week2DivisionActions pid={pid} mid={milestone.id} mockMilestone={milestone} />
      </footer>
    </>
  );
}

export function MilestoneView({
  pid,
  mode,
  mid,
}: {
  pid: string;
  mode: "list" | "new" | "detail";
  mid?: string;
}) {
  const base = `/p/${encodeURIComponent(pid)}/milestones`;
  const router = useRouter();
  const [data, setData] = useState<MilestoneData | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState("");
  const demo = isMilestoneDemo(pid);
  // Creation is a form: do not unmount it because a remote update arrives.
  useProjectReadRefresh(pid, "milestone", () => setVersion((v) => v + 1), mode !== "new");

  useEffect(() => {
    let cancelled = false;
    void loadMilestones(pid)
      .then((result) => {
        if (!cancelled) {
          setData(result);
          setError("");
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "讀取失敗。");
      });
    return () => {
      cancelled = true;
    };
  }, [pid, version]);

  const milestone = data?.milestones.find((item) => item.id === mid);
  // 12/8：這個 Milestone 有分給我、還沒設定回報頻率的任務 → 先去設定頻率（設定前不能回報）
  const needsFrequency =
    mode === "detail" &&
    !!milestone &&
    !!data?.meId &&
    data.tasks.some(
      (task) =>
        task.milestoneId === milestone.id &&
        task.progress < 100 &&
        task.reportEveryDays === null &&
        task.assigneeIds.includes(data.meId!),
    );
  useEffect(() => {
    if (needsFrequency && mid)
      router.replace(`${base}/${encodeURIComponent(mid)}/division/frequency`);
  }, [needsFrequency, mid, base, router]);
  const title =
    mode === "list"
      ? "Milestone"
      : mode === "new"
        ? "新增 milestone"
        : (milestone?.name ?? "Milestone 詳細");
  const today = todayInTaipei();

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col bg-surface text-ink">
      <header className="flex items-start gap-4 border-b border-line px-5 py-5">
        <Link
          href={mode === "list" ? `/p/${encodeURIComponent(pid)}` : base}
          aria-label="返回"
          className="text-2xl leading-none"
        >
          ‹
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-2xl font-bold">{title}</h1>
          {mode === "detail" && milestone && (
            <p className="text-sm text-ink-muted">
              {dateLabel(milestone.startDate)} – {dateLabel(milestone.endDate)}
            </p>
          )}
        </div>
        {demo && <Tag>Mock 模式</Tag>}
        {mode === "detail" && milestone && !editing && (
          <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
            編輯
          </Button>
        )}
      </header>
      {mode === "detail" && milestone && editing && data && (
        <MilestoneEditPanel
          pid={pid}
          milestone={milestone}
          tasks={data.tasks.filter((task) => task.milestoneId === milestone.id)}
          onClose={() => setEditing(false)}
          onSaved={(message) => {
            setEditing(false);
            setNotice(message);
            setVersion((v) => v + 1);
          }}
        />
      )}
      {notice && !editing && (
        <div className="px-5 pt-3">
          <Banner tone="ok" title={notice} />
        </div>
      )}
      {error ? (
        <div className="space-y-3 px-5 py-5">
          <Banner tone="danger" title="讀取失敗">
            {error}
          </Banner>
          <Button
            block
            variant="ghost"
            onClick={() => {
              setError("");
              setData(null);
              setVersion((v) => v + 1);
            }}
          >
            重新整理
          </Button>
        </div>
      ) : !data || needsFrequency ? (
        <p role="status" className="p-5 text-sm text-ink-muted">
          {needsFrequency ? "你有新的任務，先設定回報頻率…" : "讀取中…"}
        </p>
      ) : mode === "list" ? (
        <div className="space-y-3 px-5 py-5">
          {data.milestones.map((item) => (
            <MilestoneCard
              key={item.id}
              item={item}
              tasks={data.tasks.filter((task) => task.milestoneId === item.id)}
              base={base}
              today={today}
            />
          ))}
          <Link
            href={`${base}/new`}
            className="block rounded-card border border-dashed border-ink-muted bg-surface-muted/40 p-4 text-center font-bold"
          >
            ＋ 新增 milestone
          </Link>
        </div>
      ) : mode === "new" ? (
        <MilestoneForm pid={pid} base={base} />
      ) : !milestone ? (
        <div className="p-5">
          <Banner tone="warn" title="找不到 Milestone">
            請返回列表重新選擇。
          </Banner>
        </div>
      ) : (
        <MilestoneDetail
          pid={pid}
          milestone={milestone}
          tasks={data.tasks.filter((task) => task.milestoneId === milestone.id)}
          members={data.members}
          today={today}
        />
      )}
    </main>
  );
}

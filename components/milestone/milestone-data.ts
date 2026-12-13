// owner: A | Week 2 milestone read model. Writes only through C's API.
import { z } from "zod";
import { browserUserId } from "@/lib/auth/browser-user";
import { createClient } from "@/lib/supabase/client";
import {
  Milestone,
  type CreateMilestoneInput,
  type UpdateMilestoneInput,
} from "@/lib/schemas/week2";
import type { Database } from "@/lib/supabase/types";
import { id } from "@/lib/schemas/common";
import membersMock from "@/mocks/members.json";
import mock from "@/mocks/milestones.json";
import { selectActiveTasks } from "./milestone-summary";
import {
  MOCK_WEEK2_CHANGED,
  getSavedMockWeek2Tasks,
} from "@/components/division/week2-mock-division";

type Row<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Row"];

// UI read model, derived from the generated database types and shared Milestone schema.
export type MilestoneTask = Pick<Row<"tasks">, "id" | "title" | "deadline" | "progress"> & {
  milestoneId: string;
  assigneeIds: string[];
  /** null = 還沒設定回報頻率（設定前不能回報）；Mock 模式沒有這個資料 */
  reportEveryDays?: number | null;
};
export type MilestoneData = {
  milestones: Milestone[];
  tasks: MilestoneTask[];
  members: (Pick<Row<"members">, "id" | "color"> & { displayName: string })[];
  /** 目前登入者在這個專題的 member id；Mock 模式沒有 */
  meId?: string;
};

const storageKey = "g4-app:week2:demo:milestones";

export function isMilestoneDemo(pid: string) {
  return process.env.NODE_ENV !== "production" && pid === "demo";
}

function readDemo(): MilestoneData {
  const saved = sessionStorage.getItem(storageKey);
  const milestones = z.array(Milestone).parse(saved ? JSON.parse(saved) : mock.milestones);
  return {
    milestones: milestones.sort((a, b) => b.startDate.localeCompare(a.startDate)),
    tasks: milestones.flatMap(
      (milestone) =>
        getSavedMockWeek2Tasks(milestone.id) ??
        mock.tasks.filter((task) => task.milestoneId === milestone.id),
    ),
    members: membersMock.members,
  };
}

export async function loadMilestones(pid: string): Promise<MilestoneData> {
  if (isMilestoneDemo(pid)) return readDemo();
  if (!id.safeParse(pid).success) throw new Error("專題識別碼不正確。");
  const userId = await browserUserId();
  if (!userId) throw new Error("請先登入後再查看 Milestone。");
  const db = createClient();
  const [project, milestones, members, drafts, tasks] = await Promise.all([
    db.from("projects").select("id").eq("id", pid).maybeSingle(),
    db
      .from("milestones")
      .select("*")
      .eq("project_id", pid)
      .order("start_date", { ascending: false })
      .order("id"),
    db.from("members").select("id, display_name, color, user_id").eq("project_id", pid),
    db
      .from("division_drafts")
      .select("id, milestone_id")
      .eq("project_id", pid)
      .eq("status", "active")
      .not("milestone_id", "is", null),
    // 生效中分工的任務與負責人一次讀完，不用等上面的結果
    db
      .from("tasks")
      .select(
        "id, title, deadline, progress, milestone_id, draft_id, report_every_days, division_drafts!tasks_draft_id_fkey!inner(status), task_assignees(member_id)",
      )
      .eq("project_id", pid)
      .eq("division_drafts.status", "active")
      .order("deadline")
      .order("id"),
  ]);
  if (project.error) throw new Error("無法讀取專題。");
  if (!project.data) throw new Error("找不到專題，或你不是此專題的組員。");
  if (milestones.error || members.error || drafts.error) {
    throw new Error("無法讀取 Milestone 資料，請確認 Week 2 migration 已套用。");
  }

  if (tasks.error) throw new Error("無法讀取任務資料。");
  const taskRows = selectActiveTasks(tasks.data ?? [], drafts.data ?? []);

  return {
    milestones: (milestones.data ?? []).map((row) =>
      Milestone.parse({
        id: row.id,
        projectId: row.project_id,
        name: row.name,
        startDate: row.start_date,
        endDate: row.end_date,
        createdBy: row.created_by,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }),
    ),
    meId: (members.data ?? []).find((row) => row.user_id === userId)?.id,
    members: (members.data ?? []).map((row) => ({
      id: row.id,
      displayName: row.display_name,
      color: row.color,
    })),
    tasks: taskRows.map((row) => ({
      id: row.id,
      title: row.title,
      deadline: row.deadline,
      progress: row.progress,
      milestoneId: row.milestone_id!,
      reportEveryDays: row.report_every_days,
      assigneeIds: row.task_assignees.map((assignee) => assignee.member_id),
    })),
  };
}

export async function createMilestone(
  pid: string,
  input: CreateMilestoneInput,
): Promise<Milestone> {
  if (isMilestoneDemo(pid)) {
    const data = readDemo();
    const now = new Date().toISOString();
    const milestone = Milestone.parse({
      ...input,
      id: crypto.randomUUID(),
      projectId: membersMock.projectId,
      createdBy: membersMock.members[0]!.id,
      createdAt: now,
      updatedAt: now,
    });
    sessionStorage.setItem(storageKey, JSON.stringify([milestone, ...data.milestones]));
    window.dispatchEvent(new Event(MOCK_WEEK2_CHANGED));
    return milestone;
  }
  const response = await fetch(`/api/projects/${encodeURIComponent(pid)}/milestones`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const payload: unknown = await response.json();
  if (!response.ok) {
    const parsed = z.object({ error: z.object({ message: z.string() }) }).safeParse(payload);
    throw new Error(parsed.success ? parsed.data.error.message : "建立 Milestone 失敗。");
  }
  return z.object({ milestone: Milestone }).parse(payload).milestone;
}

async function milestoneRequest(
  pid: string,
  mid: string,
  method: "PATCH" | "DELETE",
  body?: unknown,
) {
  const response = await fetch(
    `/api/projects/${encodeURIComponent(pid)}/milestones/${encodeURIComponent(mid)}`,
    {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    },
  );
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = z.object({ error: z.object({ message: z.string() }) }).safeParse(payload);
    throw new Error(parsed.success ? parsed.data.error.message : "操作失敗，請再試一次。");
  }
  return payload;
}

/** 修改名稱或起訖日；截止日提前時，超出的任務截止日會被改成新的截止日（clampedTasks 項） */
export async function updateMilestone(
  pid: string,
  mid: string,
  input: UpdateMilestoneInput,
): Promise<{ milestone: Milestone; clampedTasks: number }> {
  if (isMilestoneDemo(pid)) {
    const data = readDemo();
    const current = data.milestones.find((m) => m.id === mid);
    if (!current) throw new Error("找不到這個 Milestone。");
    const milestone = Milestone.parse({
      ...current,
      ...input,
      updatedAt: new Date().toISOString(),
    });
    sessionStorage.setItem(
      storageKey,
      JSON.stringify(data.milestones.map((m) => (m.id === mid ? milestone : m))),
    );
    window.dispatchEvent(new Event(MOCK_WEEK2_CHANGED));
    return { milestone, clampedTasks: 0 };
  }
  return z
    .object({ milestone: Milestone, clampedTasks: z.number().int().nonnegative() })
    .parse(await milestoneRequest(pid, mid, "PATCH", input));
}

/** 只能刪除還沒有任務的 Milestone（伺服器會再檢查一次） */
export async function deleteMilestone(pid: string, mid: string): Promise<void> {
  if (isMilestoneDemo(pid)) {
    const data = readDemo();
    if (data.tasks.some((t) => t.milestoneId === mid))
      throw new Error("這個 Milestone 已經有任務，不能刪除");
    sessionStorage.setItem(storageKey, JSON.stringify(data.milestones.filter((m) => m.id !== mid)));
    window.dispatchEvent(new Event(MOCK_WEEK2_CHANGED));
    return;
  }
  await milestoneRequest(pid, mid, "DELETE");
}

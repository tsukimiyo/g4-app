import { notFound, redirect } from "next/navigation";
import { ContribView } from "@/components/contrib/ContribView";
import { LiveRefresh } from "@/components/nav/LiveRefresh";
import { MOCK_MODE, mockMembers, mockTasks } from "@/lib/mock-mode";
import { mockMe } from "@/lib/mock-week2";
import { loadActiveTasks } from "@/lib/project-work";
import { id as idSchema } from "@/lib/schemas/common";
import { createClient } from "@/lib/supabase/server";

// owner：B（W2）｜12/19（D）：貢獻表改成「人 → 里程碑 → 任務」，這裡多讀里程碑
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ pid: string }>;
  searchParams: Promise<{ chat?: string | string[] }>;
}) {
  const { pid } = await params;
  // 從聊天室點進來的（?chat=）→ 返回鍵回那個聊天室
  const chat = idSchema.safeParse((await searchParams).chat);
  const chatId = chat.success ? chat.data : null;
  if (MOCK_MODE) {
    return (
      <ContribView
        pid={pid}
        chatId={chatId}
        myId={mockMe.id}
        members={mockMembers}
        tasks={mockTasks.map((t) => ({
          taskId: t.id,
          title: t.title,
          progress: t.progress,
          milestoneId: null,
          assignees: t.assignees,
        }))}
        milestones={{ milestones: [], taskMilestones: {} }}
      />
    );
  }
  if (!idSchema.safeParse(pid).success) notFound();

  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user)
    redirect(
      `/login?next=${encodeURIComponent(`/p/${pid}/contrib${chatId ? `?chat=${chatId}` : ""}`)}`,
    );

  const [members, tasks, milestones, allTasks] = await Promise.all([
    db
      .from("members")
      .select("id, display_name, color, user_id")
      .eq("project_id", pid)
      .order("joined_at"),
    loadActiveTasks(db, pid),
    db
      .from("milestones")
      .select("id, name")
      .eq("project_id", pid)
      .order("start_date")
      .order("created_at"),
    // 幫忙、接手的紀錄可能指向舊版分工的任務，也要知道在哪個里程碑
    db.from("tasks").select("id, milestone_id").eq("project_id", pid).limit(5000),
  ]);
  // RLS：不是組員就讀不到任何人
  const me = members.data?.find((m) => m.user_id === user.id);
  if (members.data && !me) notFound();

  const people = (members.data ?? []).map((m) => ({
    id: m.id,
    displayName: m.display_name,
    color: m.color,
  }));
  const ok = members.data && tasks && !milestones.error && !allTasks.error;
  return (
    <ContribView
      pid={pid}
      chatId={chatId}
      myId={me?.id ?? null}
      members={ok ? people : null}
      tasks={tasks ?? []}
      milestones={{
        milestones: milestones.data ?? [],
        taskMilestones: Object.fromEntries(
          (allTasks.data ?? []).flatMap((t) => (t.milestone_id ? [[t.id, t.milestone_id]] : [])),
        ),
      }}
    >
      <LiveRefresh
        sources={[
          { table: "members", filter: `project_id=eq.${pid}` },
          { table: "tasks", filter: `project_id=eq.${pid}` },
          { table: "division_drafts", filter: `project_id=eq.${pid}` },
        ]}
      />
    </ContribView>
  );
}

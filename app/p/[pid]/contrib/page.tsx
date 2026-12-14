import { notFound, redirect } from "next/navigation";
import { ContribView } from "@/components/contrib/ContribView";
import { buildContributions } from "@/components/contrib/contrib-model";
import { LiveRefresh } from "@/components/nav/LiveRefresh";
import { MOCK_MODE, mockMembers, mockTasks } from "@/lib/mock-mode";
import { mockMe } from "@/lib/mock-week2";
import { loadActiveTasks } from "@/lib/project-work";
import { id as idSchema } from "@/lib/schemas/common";
import { createClient } from "@/lib/supabase/server";

// owner：B（W2）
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
        rows={buildContributions(mockMembers, mockTasks, mockMe.id)}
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

  const [members, tasks] = await Promise.all([
    db
      .from("members")
      .select("id, display_name, color, user_id")
      .eq("project_id", pid)
      .order("joined_at"),
    loadActiveTasks(db, pid),
  ]);
  // RLS：不是組員就讀不到任何人
  const me = members.data?.find((m) => m.user_id === user.id);
  if (members.data && !me) notFound();

  const people = (members.data ?? []).map((m) => ({
    id: m.id,
    displayName: m.display_name,
    color: m.color,
  }));
  return (
    <ContribView
      pid={pid}
      chatId={chatId}
      myId={me?.id ?? null}
      rows={members.data && tasks ? buildContributions(people, tasks, me?.id ?? null) : null}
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

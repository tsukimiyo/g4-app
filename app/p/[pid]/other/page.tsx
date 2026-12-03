import { notFound, redirect } from "next/navigation";
import { LiveRefresh } from "@/components/nav/LiveRefresh";
import { MOCK_MODE, mockMembers, mockProject } from "@/lib/mock-mode";
import { id as idSchema } from "@/lib/schemas/common";
import { createClient } from "@/lib/supabase/server";
import { OtherView } from "./OtherView";

// owner：B（W2）
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ pid: string }>;
  searchParams: Promise<{ as?: string | string[] }>;
}) {
  const { pid } = await params;
  if (MOCK_MODE) {
    // ?as=member 看不是建立者的畫面
    const isOwner = (await searchParams).as !== "member";
    return <OtherView pid={pid} project={mockProject} members={mockMembers} isOwner={isOwner} />;
  }
  if (!idSchema.safeParse(pid).success) notFound();

  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/p/${pid}/other`)}`);

  // RLS：不是組員就讀不到專題
  const [{ data: project }, { data: members }] = await Promise.all([
    db
      .from("projects")
      .select("title, final_deadline, member_count, created_by")
      .eq("id", pid)
      .maybeSingle(),
    db.from("members").select("id, display_name, color").eq("project_id", pid).order("joined_at"),
  ]);
  if (!project) notFound();

  return (
    <OtherView
      pid={pid}
      project={{
        title: project.title,
        finalDeadline: project.final_deadline,
        memberCount: project.member_count,
      }}
      members={(members ?? []).map((m) => ({
        id: m.id,
        displayName: m.display_name,
        color: m.color,
      }))}
      isOwner={project.created_by === user.id}
    >
      <LiveRefresh sources={[{ table: "members", filter: `project_id=eq.${pid}` }]} />
    </OtherView>
  );
}

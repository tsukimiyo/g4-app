import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Banner } from "@/components/ui";
import { MOCK_MODE, mockMembers, mockProject, mockTasks } from "@/lib/mock-mode";
import { id as idSchema } from "@/lib/schemas/common";
import { createClient } from "@/lib/supabase/server";
import { HomeView } from "./HomeView";

// owner：B（W1）。生效後的分工表。12/2 起加上全組進度列（ProgressRow）。
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ pid: string }>;
  searchParams: Promise<{ mock?: string | string[]; as?: string | string[] }>;
}) {
  const { pid } = await params;

  if (MOCK_MODE) {
    // 預設是「剛建好、還沒分工」的專題；?mock=active 看已生效的分工表；?as=member 看其他組員的畫面
    const sp = await searchParams;
    const showActive = sp.mock === "active";
    const asMember = sp.as === "member";
    return (
      <HomeView
        pid={pid}
        project={mockProject}
        members={mockMembers}
        active={showActive ? { version: 1 } : null}
        open={null}
        tasks={showActive ? mockTasks : []}
        isOwner={!asMember}
        ownerName={mockMembers[0]?.displayName ?? null}
        notice={<MockNotice pid={pid} showActive={showActive} asMember={asMember} />}
      />
    );
  }

  if (!idSchema.safeParse(pid).success) notFound();

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
    return (
      <main className="mx-auto w-full max-w-[480px] px-4 py-5">
        <Banner tone="warn" title="尚未設定 Supabase">
          請照 docs/setup.md 建立 .env.local，才能讀取專題與分工表。
        </Banner>
      </main>
    );
  }

  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/p/${pid}`)}`);

  // RLS：不是組員就讀不到專題
  const { data: project } = await db
    .from("projects")
    .select("id, course, team_name, title, final_deadline, member_count, created_by")
    .eq("id", pid)
    .maybeSingle();
  if (!project) notFound();

  const [membersRes, activeRes, openRes] = await Promise.all([
    db
      .from("members")
      .select("id, display_name, color, user_id")
      .eq("project_id", pid)
      .order("joined_at"),
    // 正式任務一律依 active draft 的 id 篩選：舊任務會留作歷史紀錄
    db
      .from("division_drafts")
      .select("id, version")
      .eq("project_id", pid)
      .eq("status", "active")
      .order("version", { ascending: false })
      .limit(1),
    db
      .from("division_drafts")
      .select("id, version, status")
      .eq("project_id", pid)
      .in("status", ["draft", "pending"])
      .order("version", { ascending: false })
      .limit(1),
  ]);

  const active = activeRes.data?.[0] ?? null;
  const rows = active
    ? ((
        await db
          .from("tasks")
          .select(
            "id, title, deadline, progress, report_every_days, task_assignees(member_id, part)",
          )
          .eq("project_id", pid)
          .eq("draft_id", active.id)
          .order("deadline")
      ).data ?? [])
    : [];

  // 我負責、但還沒設定回報頻率的任務數（report_every_days 為 null，spec-changes #27）
  const myMemberId = membersRes.data?.find((m) => m.user_id === user.id)?.id;
  const unsetFrequencyCount = rows.filter(
    (t) => t.report_every_days === null && t.task_assignees.some((a) => a.member_id === myMemberId),
  ).length;

  return (
    <HomeView
      pid={pid}
      unsetFrequencyCount={unsetFrequencyCount}
      project={{
        title: project.title,
        course: project.course,
        teamName: project.team_name,
        finalDeadline: project.final_deadline,
        memberCount: project.member_count,
      }}
      members={(membersRes.data ?? []).map((m) => ({
        id: m.id,
        displayName: m.display_name,
        color: m.color,
      }))}
      active={active}
      open={openRes.data?.[0] ?? null}
      isOwner={project.created_by === user.id}
      ownerName={
        membersRes.data?.find((m) => m.user_id === project.created_by)?.display_name ?? null
      }
      tasks={rows.map((t) => ({
        id: t.id,
        title: t.title,
        deadline: t.deadline,
        progress: t.progress,
        assignees: t.task_assignees.map((a) => ({ memberId: a.member_id, part: a.part })),
      }))}
    />
  );
}

function MockNotice({
  pid,
  showActive,
  asMember,
}: {
  pid: string;
  showActive: boolean;
  asMember: boolean;
}) {
  const href = (active: boolean, member: boolean) => {
    const q = new URLSearchParams();
    if (active) q.set("mock", "active");
    if (member) q.set("as", "member");
    const s = q.toString();
    return s ? `/p/${pid}?${s}` : `/p/${pid}`;
  };
  return (
    <Banner tone="warn" title="Mock 模式" className="mb-3">
      本機沒有 .env.local，這頁顯示 mocks/ 的假資料（目前是{asMember ? "一般組員" : "建立者"}
      的畫面）。
      <br />
      <Link href={href(!showActive, asMember)} className="underline">
        {showActive ? "切換成：還沒分工的專題" : "切換成：分工已生效的專題"}
      </Link>
      <br />
      <Link href={href(showActive, !asMember)} className="underline">
        {asMember ? "切換成：建立者的畫面" : "切換成：一般組員的畫面"}
      </Link>
    </Banner>
  );
}

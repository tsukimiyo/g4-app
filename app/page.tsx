import Link from "next/link";
import { redirect } from "next/navigation";
import { HomeShell } from "@/components/nav/HomeShell";
import { PlusIcon } from "@/components/nav/icons";
import { LiveRefresh } from "@/components/nav/LiveRefresh";
import { Banner } from "@/components/ui";
import { loadCurrentProfile } from "@/lib/auth/current-profile";
import { shortDate } from "@/lib/format-time";
import { MOCK_MODE, MOCK_PROJECT_ID, mockProject } from "@/lib/mock-mode";
import { loadMockProfile } from "@/lib/mock-profile";
import { mockOtherProjects } from "@/lib/mock-week2";
import { projectCardStyle, projectHues } from "@/lib/project-colors";
import { createClient } from "@/lib/supabase/server";
import { WelcomeView } from "./WelcomeView";

type ProjectCard = { id: string; title: string; finalDeadline: string };

// owner：B（W2）。沒登入 → 登入前首頁；已登入 → 專題一覽
export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ mock?: string | string[] }>;
}) {
  if (MOCK_MODE) {
    const { mock } = await searchParams;
    if (mock === "welcome") return <WelcomeView />;
    return (
      <HomeShell tab="projects" me={await loadMockProfile()}>
        <Banner tone="warn" title="Mock 模式" className="mb-4">
          本機沒有 .env.local，資料不會寫進資料庫。
          <br />
          <Link href="/?mock=welcome" className="underline">
            看登入前首頁
          </Link>
          ｜
          <Link href="/?mock=empty" className="underline">
            看沒有專題
          </Link>
          ｜
          <Link href="/join/FULL-0000" className="underline">
            看加入失敗
          </Link>
        </Banner>
        <ProjectGrid projects={mock === "empty" ? [] : [mockProject, ...mockOtherProjects]} />
      </HomeShell>
    );
  }

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
    return (
      <WelcomeView
        notice={
          <Banner tone="warn" title="尚未設定 Supabase">
            請照 docs/setup.md 建立 .env.local，才能登入與讀取專題。
          </Banner>
        }
      />
    );
  }

  const db = await createClient();
  const profile = await loadCurrentProfile(db);
  if (!profile) return <WelcomeView />;
  if (profile.needsSetup) redirect("/profile");

  const { data: mine, error: memberError } = await db
    .from("members")
    .select("project_id")
    .eq("user_id", profile.userId);
  const ids = (mine ?? []).map((m) => m.project_id);
  const { data: projects, error: projectError } = ids.length
    ? await db
        .from("projects")
        .select("id, title, final_deadline")
        .in("id", ids)
        .order("created_at", { ascending: false })
    : { data: [], error: null };
  const failed = memberError || projectError;

  return (
    <HomeShell tab="projects" me={profile}>
      <LiveRefresh sources={[{ table: "members", filter: `user_id=eq.${profile.userId}` }]} />
      {failed && <Banner tone="danger" title="讀取專題失敗，請重新整理" className="mb-3" />}
      <ProjectGrid
        projects={(projects ?? []).map((p) => ({
          id: p.id,
          title: p.title,
          finalDeadline: p.final_deadline,
        }))}
      />
    </HomeShell>
  );
}

/** projects：新的在前 */
function ProjectGrid({ projects }: { projects: ProjectCard[] }) {
  const hues = projectHues(projects.map((p) => p.id).reverse());
  return (
    <ul className="grid grid-cols-2 gap-3">
      {projects.map((p) => (
        <li key={p.id}>
          <Link
            href={`/p/${MOCK_MODE ? MOCK_PROJECT_ID : p.id}/personal`}
            style={projectCardStyle(hues.get(p.id)!)}
            className="flex h-full min-h-36 flex-col justify-between gap-2 rounded-card border p-3"
          >
            <span className="font-bold break-words">{p.title}</span>
            <span className="text-xs">截止 {shortDate(p.finalDeadline)}</span>
          </Link>
        </li>
      ))}
      <li>
        <Link
          href="/p/new"
          className="flex h-full min-h-36 flex-col items-center justify-center gap-2 rounded-card border border-dashed border-ink-muted bg-surface-muted/40 p-3 text-sm font-bold"
        >
          <span className="grid size-9 place-items-center rounded-full bg-brand text-brand-ink">
            <PlusIcon />
          </span>
          建立專題
        </Link>
      </li>
    </ul>
  );
}

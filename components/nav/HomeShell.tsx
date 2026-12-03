// 專題外的兩頁（任務一覽、專題一覽）共用外框：標題、個人資料入口、底部導覽列。owner：B
import Link from "next/link";
import type { ReactNode } from "react";
import { Avatar, type AvatarMember } from "@/components/ui";
import { HomeNav } from "./HomeNav";
import { PageHeader } from "./PageHeader";

export function HomeShell({
  tab,
  me,
  children,
}: {
  tab: "tasks" | "projects";
  me: AvatarMember;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <main className="flex flex-1 flex-col">
        <PageHeader
          title={tab === "tasks" ? "任務一覽" : "專題一覽"}
          right={
            <Link href="/profile" aria-label="個人資料">
              <Avatar member={me} ring />
            </Link>
          }
        />
        <div className="flex-1 px-5 py-4">{children}</div>
      </main>
      <HomeNav tab={tab} />
    </div>
  );
}

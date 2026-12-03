import type { ReactNode } from "react";
import { ProjectShell } from "@/components/nav/ProjectNav";

// 專題內共用外框：底部導覽列（只在各分頁第一層顯示）。owner：B（W2）
export default async function ProjectLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ pid: string }>;
}) {
  const { pid } = await params;
  return <ProjectShell pid={pid}>{children}</ProjectShell>;
}

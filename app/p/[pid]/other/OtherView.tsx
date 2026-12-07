// 「其他」的畫面：貢獻表入口、專題資訊、組員、邀請、刪除專題。owner：B
import Link from "next/link";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/nav/PageHeader";
import { SectionLabel } from "@/components/nav/labels";
import { AvatarList, buttonClass } from "@/components/ui";
import { DeleteProject } from "../DeleteProject";
import { TimeMachine } from "@/components/time-machine/TimeMachine";

export type OtherViewProps = {
  pid: string;
  project: {
    title: string;
    finalDeadline: string;
    memberCount: number;
  };
  members: { id: string; displayName: string; color: string }[];
  /** 只有建立者能刪除專題 */
  isOwner: boolean;
  /** 自動更新 */
  children?: ReactNode;
};

export function OtherView({ pid, project, members, isOwner, children }: OtherViewProps) {
  const base = `/p/${encodeURIComponent(pid)}`;
  const info = [
    ["專題名稱", project.title],
    ["最終截止", project.finalDeadline],
  ];
  return (
    <main>
      {children}
      <PageHeader title="其他" back={`${base}/personal`} backLabel="返回個人" />
      <div className="px-5 py-4">
        <ul className="rounded-card border border-line">
          <MenuItem href={`${base}/contrib`} label="貢獻表" />
          <MenuItem
            href={`${base}/invite`}
            label="邀請組員"
            note={`${members.length}/${project.memberCount} 人`}
          />
        </ul>

        <SectionLabel>組員</SectionLabel>
        <AvatarList items={members.map((m) => ({ member: m }))} />

        <SectionLabel>專題資訊</SectionLabel>
        <dl className="rounded-card border border-line text-sm">
          {info.map(([label, value]) => (
            <div
              key={label}
              className="flex justify-between gap-4 border-b border-line px-3 py-3 last:border-b-0"
            >
              <dt className="flex-none text-ink-muted">{label}</dt>
              <dd className="min-w-0 text-right break-words">{value}</dd>
            </div>
          ))}
        </dl>

        {/* D（12/8 決議）：只有測試專題會出現 */}
        <TimeMachine pid={pid} />

        <Link href="/projects" className={`${buttonClass({ variant: "ghost", block: true })} mt-6`}>
          返回專題一覽
        </Link>
        {/* 只有建立者看得到，API 也會再檢查一次 */}
        {isOwner && <DeleteProject pid={pid} title={project.title} />}
      </div>
    </main>
  );
}

function MenuItem({ href, label, note }: { href: string; label: string; note?: string }) {
  return (
    <li className="border-b border-line last:border-b-0">
      <Link href={href} className="flex items-center gap-3 px-3 py-4 text-sm">
        <span className="flex-1 font-bold">{label}</span>
        {note && <span className="text-xs text-ink-muted">{note}</span>}
        <span aria-hidden="true" className="text-ink-muted">
          ›
        </span>
      </Link>
    </li>
  );
}

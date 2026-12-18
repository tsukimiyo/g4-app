// 貢獻表裡一個人的項目：里程碑 → 任務（12/19 組上決議）。貢獻表頁與助教查看頁共用。owner：D
import { entryText, type MilestoneGroup } from "@/lib/contrib/contribution-groups";
import { timeLabel } from "@/lib/format-time";

export function Partners({ names }: { names: readonly string[] }) {
  if (names.length === 0) return null;
  return <span className="text-ink-muted">（與{names.join("、")}一起）</span>;
}

export function MilestoneList({ groups }: { groups: readonly MilestoneGroup[] }) {
  if (groups.length === 0) return <p className="text-[13px] text-ink-muted">—</p>;
  return (
    <div className="space-y-2 text-[13px]">
      {groups.map((g) => (
        <section key={g.id ?? "other"}>
          <h4 className="text-xs font-bold text-ink-muted">{g.name}</h4>
          <ul className="min-w-0 break-words">
            {g.entries.map((e) => (
              <li key={e.key}>
                {entryText(e)}
                {!e.done && <span className="text-ink-muted">（未完工）</span>}
                <Partners names={e.partners} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** 期限文字：一律帶日期（例如 12/22 21:00） */
export const deadlineText = (iso: string) => timeLabel(iso, new Date(0));

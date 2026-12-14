// 整理過的貢獻表裡，一個人的項目（依種類分組）。貢獻表頁與助教查看頁的卡片共用。owner：B／D
import { Fragment } from "react";
import type { ReviewedSection } from "./contrib-model";

export function Partners({ names }: { names: readonly string[] }) {
  if (names.length === 0) return null;
  return <span className="text-ink-muted">（與{names.join("、")}一起）</span>;
}

export function ReviewedList({ sections }: { sections: readonly ReviewedSection[] }) {
  return (
    <dl className="grid grid-cols-[3rem_1fr] gap-y-1 text-[13px]">
      {sections.length === 0 && <dd className="col-span-2 text-ink-muted">—</dd>}
      {sections.map((s) => (
        <Fragment key={s.label}>
          <dt className="text-ink-muted">{s.label}</dt>
          <dd className="min-w-0 break-words">
            {s.entries.map((e) => (
              <p key={e.key}>
                {e.title}
                {e.part && `・${e.part}`}
                {!e.done && <span className="text-ink-muted">（未完工）</span>}
                <Partners names={e.partners} />
              </p>
            ))}
          </dd>
        </Fragment>
      ))}
    </dl>
  );
}

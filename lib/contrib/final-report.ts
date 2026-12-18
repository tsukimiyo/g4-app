// 寄給助教的附件：期末貢獻表＋互評（12/19 組上決議，一封信一個 HTML 附件）。owner：D
// 純函式；測試：tests/unit/final-report.test.ts。內容都經過跳脫，組員填的文字不會變成 HTML。
import type {
  ContributionItem,
  ContributionMilestones,
} from "@/lib/schemas/week3-contribution-review";
import type { PeriodCount } from "@/lib/schemas/week3-contributions";
import { entryText, personGroups } from "./contribution-groups";

export type FinalReportInput = {
  project: { course: string; teamName: string; title: string };
  /** 加入順序 */
  members: readonly { id: string; displayName: string }[];
  items: readonly ContributionItem[];
  milestones: ContributionMilestones;
  counts: ReadonlyMap<string, { reports: PeriodCount; reviews: PeriodCount }>;
  peer: readonly { reviewerId: string; revieweeId: string; score: number; comment: string | null }[];
  /** confirmed = 全組同意過半；timeout = 3 天內沒有同意過半，用最新的草稿 */
  finalKind: "confirmed" | "timeout";
  /** 台北日期 YYYY/MM/DD */
  date: string;
};

export const MISSED_PEER_TEXT = "這個人沒在時間內完成互評";

const esc = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

/** 沒交互評的組員 */
export function missedPeerReviewers(input: Pick<FinalReportInput, "members" | "peer">) {
  const submitted = new Set(input.peer.map((p) => p.reviewerId));
  return input.members.filter((m) => !submitted.has(m.id));
}

export function finalReportHtml(input: FinalReportInput): string {
  const names = new Map(input.members.map((m) => [m.id, m.displayName]));
  const missed = missedPeerReviewers(input);
  const count = (c: PeriodCount | undefined) => (c ? `${c.done}／${c.due}` : "—");

  const contribution = input.members
    .map((m) => {
      const groups = personGroups(input.items, m.id, names, input.milestones);
      const c = input.counts.get(m.id);
      const body =
        groups.length === 0
          ? "<p class=muted>—</p>"
          : groups
              .map(
                (g) =>
                  `<h4>${esc(g.name)}</h4><ul>${g.entries
                    .map(
                      (e) =>
                        `<li>${esc(entryText(e))}${e.done ? "" : "<span class=muted>（未完工）</span>"}${
                          e.partners.length
                            ? `<span class=muted>（與${esc(e.partners.join("、"))}一起）</span>`
                            : ""
                        }</li>`,
                    )
                    .join("")}</ul>`,
              )
              .join("");
      return `<section><h3>${esc(m.displayName)}</h3>${body}<p class=muted>完成回報 ${count(
        c?.reports,
      )} 期・完成檢查 ${count(c?.reviews)} 次</p></section>`;
    })
    .join("");

  const peer = input.members
    .map((target) => {
      const rows = input.members
        .map((reviewer) => {
          const r = input.peer.find(
            (p) => p.reviewerId === reviewer.id && p.revieweeId === target.id,
          );
          const who = `${esc(reviewer.displayName)}${reviewer.id === target.id ? "（自評）" : ""}`;
          return r
            ? `<tr><td>${who}</td><td class=num>${r.score}</td><td>${esc(r.comment ?? "")}</td></tr>`
            : `<tr><td>${who}</td><td class=num>—</td><td class=muted>${MISSED_PEER_TEXT}</td></tr>`;
        })
        .join("");
      return `<section><h3>${esc(target.displayName)} 收到的互評</h3><table><thead><tr><th>評分的人</th><th>分數</th><th>評語</th></tr></thead><tbody>${rows}</tbody></table></section>`;
    })
    .join("");

  const status =
    input.finalKind === "confirmed"
      ? "全組同意過半確認的貢獻表。"
      : "3 天內沒有同意過半，以下是期限到時最新的貢獻表草稿（未經全組確認）。";
  const { course, teamName, title } = input.project;
  return `<!DOCTYPE html>
<html lang="zh-Hant"><head><meta charset="utf-8"><title>${esc(teamName)} 期末貢獻表與互評</title>
<style>body{font-family:sans-serif;max-width:720px;margin:24px auto;padding:0 16px;line-height:1.6}
h1{font-size:20px}h2{font-size:17px;margin-top:32px;border-bottom:1px solid;padding-bottom:4px}h3{font-size:15px;margin:20px 0 4px}h4{font-size:14px;margin:8px 0 0}
ul{margin:4px 0;padding-left:20px}.muted{color:gray}table{border-collapse:collapse;width:100%;font-size:14px}
th,td{border:1px solid silver;padding:4px 8px;text-align:left;vertical-align:top}.num{text-align:right;white-space:nowrap}</style></head>
<body><p class=muted>${esc(course)}・${esc(teamName)}</p><h1>${esc(title)}</h1><p class=muted>${input.date} 產生</p>
<h2>期末貢獻表</h2><p>${status}</p>${contribution}
<h2>互評（0–10 分，只有助教看得到）</h2>${
    missed.length
      ? `<p>${esc(missed.map((m) => m.displayName).join("、"))}：${MISSED_PEER_TEXT}。</p>`
      : "<p>全組都在期限內完成互評。</p>"
  }${peer}
</body></html>
`;
}

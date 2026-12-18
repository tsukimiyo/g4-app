// 寄給助教的附件：期末貢獻表＋互評。owner：D
// 12/19 組上決議：一封信、一個附件；第二次 12/19 回饋：不要用 HTML，貢獻表和互評一起畫成一張 PNG 圖片。
// 這裡是純函式：把內容排成一行一行（finalReportLines），估計圖片高度（reportHeight），
// 以及畫不出圖片時放進信件內文的純文字版（finalReportText）。真正畫圖在 final-report-image.tsx。
// 測試：tests/unit/final-report.test.ts。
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

/** 圖片上的一行（或一列） */
export type ReportLine =
  | {
      kind: "meta" | "title" | "section" | "para" | "person" | "milestone" | "entry" | "muted";
      text: string;
    }
  | { kind: "peerHead" }
  | { kind: "peerRow"; who: string; score: string; comment: string; missed: boolean };

/** 沒交互評的組員 */
export function missedPeerReviewers(input: Pick<FinalReportInput, "members" | "peer">) {
  const submitted = new Set(input.peer.map((p) => p.reviewerId));
  return input.members.filter((m) => !submitted.has(m.id));
}

/** 貢獻表（人 → 里程碑 → 任務）＋互評（每個人收到的評分），由上到下 */
export function finalReportLines(input: FinalReportInput): ReportLine[] {
  const names = new Map(input.members.map((m) => [m.id, m.displayName]));
  const missed = missedPeerReviewers(input);
  const count = (c: PeriodCount | undefined) => (c ? `${c.done}／${c.due}` : "—");
  const { course, teamName, title } = input.project;
  const lines: ReportLine[] = [
    { kind: "meta", text: `${course}・${teamName}` },
    { kind: "title", text: title },
    { kind: "meta", text: `${input.date} 產生` },
    { kind: "section", text: "期末貢獻表" },
    {
      kind: "para",
      text:
        input.finalKind === "confirmed"
          ? "全組同意過半確認的貢獻表。"
          : "3 天內沒有同意過半，以下是期限到時最新的貢獻表草稿（未經全組確認）。",
    },
  ];
  for (const m of input.members) {
    lines.push({ kind: "person", text: m.displayName });
    const groups = personGroups(input.items, m.id, names, input.milestones);
    if (groups.length === 0) lines.push({ kind: "muted", text: "—" });
    for (const g of groups) {
      lines.push({ kind: "milestone", text: g.name });
      for (const e of g.entries)
        lines.push({
          kind: "entry",
          text:
            entryText(e) +
            (e.done ? "" : "（未完工）") +
            (e.partners.length ? `（與${e.partners.join("、")}一起）` : ""),
        });
    }
    const c = input.counts.get(m.id);
    lines.push({
      kind: "muted",
      text: `完成回報 ${count(c?.reports)} 期・完成檢查 ${count(c?.reviews)} 次`,
    });
  }

  lines.push(
    { kind: "section", text: "互評（0–10 分，只有助教看得到）" },
    {
      kind: "para",
      text: missed.length
        ? `${missed.map((m) => m.displayName).join("、")}：${MISSED_PEER_TEXT}。`
        : "全組都在期限內完成互評。",
    },
  );
  for (const target of input.members) {
    lines.push({ kind: "person", text: `${target.displayName} 收到的互評` }, { kind: "peerHead" });
    for (const reviewer of input.members) {
      const r = input.peer.find((p) => p.reviewerId === reviewer.id && p.revieweeId === target.id);
      const who = `${reviewer.displayName}${reviewer.id === target.id ? "（自評）" : ""}`;
      lines.push(
        r
          ? { kind: "peerRow", who, score: String(r.score), comment: r.comment ?? "", missed: false }
          : { kind: "peerRow", who, score: "—", comment: MISSED_PEER_TEXT, missed: true },
      );
    }
  }
  return lines;
}

/** 畫不出圖片時放進信件內文的純文字版 */
export function finalReportText(lines: readonly ReportLine[]): string {
  return lines
    .map((l) => {
      switch (l.kind) {
        case "section":
          return `\n【${l.text}】`;
        case "person":
          return `\n${l.text}`;
        case "milestone":
          return `  ${l.text}`;
        case "entry":
          return `    ・${l.text}`;
        case "muted":
          return `  ${l.text}`;
        case "peerHead":
          return "  評分的人｜分數｜評語";
        case "peerRow":
          return `  ${l.who}｜${l.score}｜${l.comment}`;
        default:
          return l.text;
      }
    })
    .join("\n");
}

// ---- 圖片的版面（畫圖與估高度共用，改一邊要一起改） ----

export const REPORT_WIDTH = 900;
export const REPORT_PADDING = 48;
export const LINE_HEIGHT = 1.5;
/** 互評表格的欄寬：評分的人、分數；評語用剩下的寬度 */
export const PEER_COLUMNS = { who: 210, score: 70, cellPadding: 10 } as const;
export const ENTRY_INDENT = 28;

type TextKind = Exclude<ReportLine["kind"], "peerHead" | "peerRow">;
/** 字級、上方間距、下方間距（px） */
export const LINE_STYLE: Record<TextKind | "peer", { size: number; top: number; bottom: number }> =
  {
    meta: { size: 18, top: 0, bottom: 2 },
    title: { size: 34, top: 4, bottom: 4 },
    section: { size: 28, top: 36, bottom: 12 },
    para: { size: 20, top: 0, bottom: 8 },
    person: { size: 24, top: 22, bottom: 4 },
    milestone: { size: 20, top: 8, bottom: 0 },
    entry: { size: 20, top: 0, bottom: 0 },
    muted: { size: 18, top: 4, bottom: 0 },
    peer: { size: 18, top: 0, bottom: 0 },
  };

/** 字寬估計：中文、全形字一個字級寬，其他（英數）0.6 個字級寬，寧可估寬一點 */
function textWidth(text: string, size: number): number {
  let width = 0;
  for (const ch of text) width += (ch.codePointAt(0) ?? 0) > 0x2e7f ? size : size * 0.6;
  return width;
}

/** 這段文字在這個寬度內要幾行（換行常常不能剛好塞滿，留一點餘裕） */
export function lineCount(text: string, size: number, width: number): number {
  return Math.max(1, Math.ceil(textWidth(text, size) / (width * 0.92)));
}

/** 圖片高度：照版面估每一行的高度加起來，最後多留一點空白，免得最下面被切掉 */
export function reportHeight(lines: readonly ReportLine[]): number {
  const content = REPORT_WIDTH - REPORT_PADDING * 2;
  const commentWidth =
    content - PEER_COLUMNS.who - PEER_COLUMNS.score - PEER_COLUMNS.cellPadding * 6;
  const peer = LINE_STYLE.peer;
  const lineBox = (size: number) => Math.ceil(size * LINE_HEIGHT);
  let height = REPORT_PADDING * 2 + 40;
  for (const l of lines) {
    if (l.kind === "peerHead") height += lineBox(peer.size) + PEER_COLUMNS.cellPadding;
    else if (l.kind === "peerRow") {
      const rows = Math.max(
        lineCount(l.who, peer.size, PEER_COLUMNS.who - PEER_COLUMNS.cellPadding * 2),
        lineCount(l.comment || " ", peer.size, commentWidth),
      );
      height += rows * lineBox(peer.size) + PEER_COLUMNS.cellPadding + 1;
    } else {
      const s = LINE_STYLE[l.kind];
      const width = l.kind === "entry" ? content - ENTRY_INDENT : content;
      height += s.top + s.bottom + lineCount(l.text, s.size, width) * lineBox(s.size);
      if (l.kind === "section") height += 2; // 底線
    }
  }
  return Math.ceil(height);
}

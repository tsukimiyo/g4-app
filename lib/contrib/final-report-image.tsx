// 把期末貢獻表＋互評畫成一張 PNG（寄給助教的附件）。owner：D
// 用 Next 內建的 next/og（Satori＋resvg），不用另外裝套件。版面與高度估計在 final-report.ts。
// 字型：next/og 內建的字型沒有中文，寄信時才從 Google Fonts 下載思源黑體（Noto Sans TC）完整字型檔，
// 不帶任何專題內容（不用 text= 子集，免得把組員填的字送出去）；同一個 instance 只下載一次。
import "server-only";
import { ImageResponse } from "next/og";
import {
  ENTRY_INDENT,
  LINE_HEIGHT,
  LINE_STYLE,
  PEER_COLUMNS,
  REPORT_PADDING,
  REPORT_WIDTH,
  reportHeight,
  type ReportLine,
} from "./final-report";

const FAMILY = "Noto Sans TC";
export type ReportFont = { data: ArrayBuffer; weight: 400 | 700 };

async function downloadFont(weight: 400 | 700): Promise<ReportFont> {
  const css = await fetch(
    `https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@${weight}`,
    { signal: AbortSignal.timeout(15_000) },
  );
  if (!css.ok) throw new Error(`FONT_CSS_${css.status}`);
  // 沒有瀏覽器的 User-Agent 時，Google Fonts 給的是一整個 TTF（Satori 讀不了 woff2）
  const url = /src:\s*url\((https:[^)]+)\)\s*format\('(?:truetype|opentype)'\)/.exec(
    await css.text(),
  )?.[1];
  if (!url) throw new Error("FONT_URL_NOT_FOUND");
  const file = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!file.ok) throw new Error(`FONT_FILE_${file.status}`);
  return { data: await file.arrayBuffer(), weight };
}

let fonts: Promise<ReportFont[]> | null = null;
function reportFonts(): Promise<ReportFont[]> {
  fonts ??= Promise.all([downloadFont(400), downloadFont(700)]).catch((err: unknown) => {
    fonts = null; // 下次再試
    throw err;
  });
  return fonts;
}

const MUTED = "dimgray";
const RULE = "silver";

function TextLine({ line }: { line: Extract<ReportLine, { text: string }> }) {
  const s = LINE_STYLE[line.kind];
  const bold = ["title", "section", "person", "milestone"].includes(line.kind);
  const muted = ["meta", "muted"].includes(line.kind);
  const base = {
    display: "flex",
    fontSize: s.size,
    lineHeight: LINE_HEIGHT,
    marginTop: s.top,
    marginBottom: s.bottom,
    fontWeight: bold ? 700 : 400,
    color: muted ? MUTED : "black",
    wordBreak: "break-all",
  } as const;
  if (line.kind === "entry")
    return (
      <div style={{ ...base, flexDirection: "row" }}>
        <div style={{ display: "flex", width: ENTRY_INDENT, flexShrink: 0 }}>・</div>
        <div style={{ display: "flex", flex: 1 }}>{line.text}</div>
      </div>
    );
  if (line.kind === "section")
    return <div style={{ ...base, borderBottom: "2px solid black" }}>{line.text}</div>;
  return <div style={base}>{line.text}</div>;
}

function PeerRow({
  who,
  score,
  comment,
  head = false,
  missed = false,
}: {
  who: string;
  score: string;
  comment: string;
  head?: boolean;
  missed?: boolean;
}) {
  const pad = PEER_COLUMNS.cellPadding;
  const cell = {
    display: "flex",
    padding: `${pad / 2}px ${pad}px`,
    wordBreak: "break-all",
  } as const;
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "row",
        fontSize: LINE_STYLE.peer.size,
        lineHeight: LINE_HEIGHT,
        fontWeight: head ? 700 : 400,
        backgroundColor: head ? "whitesmoke" : "white",
        borderBottom: `1px solid ${RULE}`,
      }}
    >
      <div style={{ ...cell, width: PEER_COLUMNS.who, flexShrink: 0 }}>{who}</div>
      <div
        style={{ ...cell, width: PEER_COLUMNS.score, flexShrink: 0, justifyContent: "flex-end" }}
      >
        {score}
      </div>
      <div style={{ ...cell, flex: 1, color: missed ? MUTED : "black" }}>{comment}</div>
    </div>
  );
}

/** 畫成 PNG。fonts 給測試用；正式寄信時不給，從 Google Fonts 下載 */
export async function finalReportPng(
  lines: readonly ReportLine[],
  fontData?: ReportFont[],
): Promise<Buffer> {
  const loaded = fontData ?? (await reportFonts());
  const image = new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          width: "100%",
          height: "100%",
          padding: REPORT_PADDING,
          backgroundColor: "white",
          color: "black",
          fontFamily: FAMILY,
        }}
      >
        {lines.map((line, i) =>
          line.kind === "peerHead" ? (
            <PeerRow key={i} who="評分的人" score="分數" comment="評語" head />
          ) : line.kind === "peerRow" ? (
            <PeerRow
              key={i}
              who={line.who}
              score={line.score}
              comment={line.comment}
              missed={line.missed}
            />
          ) : (
            <TextLine key={i} line={line} />
          ),
        )}
      </div>
    ),
    {
      width: REPORT_WIDTH,
      height: reportHeight(lines),
      fonts: loaded.map((f) => ({ name: FAMILY, data: f.data, weight: f.weight, style: "normal" })),
    },
  );
  return Buffer.from(await image.arrayBuffer());
}

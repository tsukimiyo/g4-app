// eval 用：把 LINE 匯出檔每句的日期補到 parseTxt() 的訊息上，模擬「聊天室匯入」（每句帶自己的日期）。owner：E
// 純函式，測試在 tests/unit/message-dates.test.ts。
//
// 逐字稿上傳（parseTxt）目前不帶逐句日期，聊天室匯入（chatToTranscript）才有；
// eval 案例加 "perMessageDates": true 時用這個函式，讓 LINE 逐字稿走聊天室匯入的格式。
// parseTxt() 的 LINE 訊息就是 parseLineExport() 的結果去掉前面 dropped 句，順序相同，所以照位置對回去。
import type { TranscriptMessage } from "@/lib/schemas/transcript";
import { LINE_HEADER, parseLineExport } from "@/lib/transcript/parse-line";

export function withMessageDates(
  text: string,
  messages: TranscriptMessage[],
  dropped: number,
): TranscriptMessage[] {
  const lines = text.replace(/^﻿/, "").split(/\r\n|\r|\n/);
  const firstLine = lines.find((l) => l.trim() !== "")?.trim() ?? "";
  if (!LINE_HEADER.test(firstLine)) {
    throw new Error("perMessageDates 只能用在 LINE 匯出檔（第一行是 [LINE] …）");
  }
  const dated = parseLineExport(lines).messages.slice(dropped);
  if (dated.length !== messages.length) {
    throw new Error(`逐句日期對不上：LINE ${dated.length} 句、parseTxt ${messages.length} 句`);
  }
  return messages.map((m, i) => {
    const date = dated[i]!.date;
    return date ? { ...m, date } : m;
  });
}

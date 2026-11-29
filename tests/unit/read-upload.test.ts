// owner：D
import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES, readUpload } from "@/lib/transcript/read-upload";

const txt = (content: BlobPart, name = "meeting.txt", type = "text/plain") =>
  new File([content], name, { type });

describe("readUpload", () => {
  it("UTF-8 的 .txt → 文字", async () => {
    expect(await readUpload(txt("13:05 品妤：好"))).toEqual({ ok: true, text: "13:05 品妤：好" });
  });
  it("開頭的 BOM 會被去掉", async () => {
    const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("品妤：好")]);
    expect(await readUpload(txt(bom))).toEqual({ ok: true, text: "品妤：好" });
  });
  it("副檔名不分大小寫；不看 MIME（手機常回報空字串或 octet-stream）", async () => {
    expect((await readUpload(txt("a：b", "LINE.TXT", ""))).ok).toBe(true);
    expect((await readUpload(txt("a：b", "x.txt", "application/octet-stream"))).ok).toBe(true);
  });
  it("沒有檔案或是一般文字欄位 → 400 FILE_MISSING", async () => {
    expect(await readUpload(null)).toMatchObject({ ok: false, status: 400, code: "FILE_MISSING" });
    expect(await readUpload("13:05 品妤：好")).toMatchObject({ code: "FILE_MISSING" });
  });
  it("不是 .txt → 415 NOT_TXT", async () => {
    for (const name of ["notes.docx", "notes.txt.pdf", "notes", "txt"]) {
      expect(await readUpload(txt("x", name))).toMatchObject({ status: 415, code: "NOT_TXT" });
    }
  });
  it("超過 2 MB → 413 FILE_TOO_LARGE；剛好 2 MB 可以", async () => {
    expect(await readUpload(txt(new Uint8Array(MAX_UPLOAD_BYTES + 1).fill(0x61)))).toMatchObject({
      status: 413,
      code: "FILE_TOO_LARGE",
    });
    expect((await readUpload(txt(new Uint8Array(MAX_UPLOAD_BYTES).fill(0x61)))).ok).toBe(true);
  });
  it("Big5 編碼 → 400 NOT_UTF8", async () => {
    // 「品妤」的 Big5 位元組，不是合法的 UTF-8
    const big5 = new Uint8Array([0xab, 0x7e, 0xa9, 0x40, 0xa1, 0x47, 0xa6, 0x6e]);
    expect(await readUpload(txt(big5))).toMatchObject({ status: 400, code: "NOT_UTF8" });
  });
});

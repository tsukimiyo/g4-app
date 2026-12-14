import { describe, expect, it } from "vitest";
import { parseEmails } from "@/lib/parse-emails";

describe("parseEmails", () => {
  it("逗號、分號、空白、換行都可以分隔", () => {
    expect(parseEmails("a@x.tw, b@x.tw；c@x.tw\nd@x.tw")).toEqual([
      "a@x.tw",
      "b@x.tw",
      "c@x.tw",
      "d@x.tw",
    ]);
    expect(parseEmails("  ")).toEqual([]);
    expect(parseEmails(undefined)).toEqual([]);
  });
});

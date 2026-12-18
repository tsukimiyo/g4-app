import { describe, expect, it } from "vitest";
import { joinName, splitName } from "@/lib/person-name";

describe("joinName", () => {
  it("中文姓名直接接起來", () => {
    expect(joinName("張", "程翔")).toBe("張程翔");
    expect(joinName(" 歐陽 ", " 娜娜 ")).toBe("歐陽娜娜");
  });
  it("英文姓名中間加空格", () => {
    expect(joinName("Wang", "Amy")).toBe("Wang Amy");
  });
  it("只填一邊就用那一邊", () => {
    expect(joinName("", "程翔")).toBe("程翔");
    expect(joinName("張", " ")).toBe("張");
  });
});

describe("splitName", () => {
  it("中文名第一個字當姓", () => {
    expect(splitName("張程翔")).toEqual({ family: "張", given: "程翔" });
  });
  it("有空格就從第一個空格分開", () => {
    expect(splitName("Wang Amy Lin")).toEqual({ family: "Wang", given: "Amy Lin" });
  });
  it("猜不出來就全部當名字", () => {
    expect(splitName("Amy")).toEqual({ family: "", given: "Amy" });
    expect(splitName("")).toEqual({ family: "", given: "" });
  });
  it("分開再合起來是原本的名字", () => {
    for (const n of ["張程翔", "Wang Amy"]) {
      const { family, given } = splitName(n);
      expect(joinName(family, given)).toBe(n);
    }
  });
});

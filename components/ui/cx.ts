/** 合併 className，略過 false / null / undefined */
export function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

/** 鍵盤操作時的外框（prototype 用橘色） */
export const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-warn";

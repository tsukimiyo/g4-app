// 個人資料可以選的頭貼顏色（存進 profiles.avatar_color 的資料，不是畫面 token）。owner：B
// 色碼取自 Revised Prototype 的組員色盤。專題內的頭貼仍用 members.color（加入時由 API 指定）。
export const AVATAR_COLORS = [
  { value: "#14907F", label: "青綠" },
  { value: "#D04F78", label: "粉紅" },
  { value: "#3A74CC", label: "藍" },
  { value: "#8452C4", label: "紫" },
  { value: "#D9711C", label: "橘" },
  { value: "#5F6670", label: "灰" },
] as const;

export const DEFAULT_AVATAR_COLOR: string = AVATAR_COLORS[0].value;

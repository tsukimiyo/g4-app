// Mock 模式：本機沒有 .env.local（沒有 Supabase）時，B 的頁面改用 mocks/ 的假資料，
// 可以在本機走完「登入 → 建專題 → 邀請 → 加入 → 首頁分工表」。owner：B
// 只在開發時生效；production build 一律是 false。有了 .env.local 就自動關閉。
import draftMock from "@/mocks/division-draft.json";
import membersMock from "@/mocks/members.json";

export const MOCK_MODE =
  process.env.NODE_ENV !== "production" &&
  (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);

/** 跟 A 的分工頁一致：pid 是 "demo" 時，A 的匯入、手動分配、調整頁都走假資料 */
export const MOCK_PROJECT_ID = "demo";

/** 加入頁測錯誤用：邀請碼開頭是 BAD → 邀請失效，開頭是 FULL → 人數已滿 */
export const MOCK_INVITE_CODE = "MOCK-2345";

export const mockProject = {
  id: MOCK_PROJECT_ID,
  title: "期末專題（mock）",
  course: "多媒體",
  teamName: "第 4 組",
  finalDeadline: membersMock.finalDeadline,
  memberCount: membersMock.members.length,
};

export const mockMembers = membersMock.members;

// 讓分工表看得到不同的進度色塊
const PROGRESS = [50, 25, 10, 0, 75, 90, 100];

/** 把 A 的草稿 mock 當成已生效的分工 */
export const mockTasks = draftMock.draft.tasks.map((t, i) => ({
  id: t.key,
  title: t.title,
  deadline: t.deadline,
  progress: PROGRESS[i % PROGRESS.length]!,
  assignees: t.assignees,
}));

// Mock 模式的個人資料：存在 cookie，Server Component 才讀得到剛存的名字和顏色。owner：B
import "server-only";
import { cookies } from "next/headers";
import { DEFAULT_AVATAR_COLOR } from "@/lib/avatar-colors";
import { MOCK_PROFILE_COOKIE, mockMe } from "@/lib/mock-week2";
import { SaveProfileInput } from "@/lib/schemas/week2";

export async function loadMockProfile(): Promise<{ displayName: string; color: string }> {
  const raw = (await cookies()).get(MOCK_PROFILE_COOKIE)?.value;
  try {
    const saved = SaveProfileInput.parse(JSON.parse(raw ?? ""));
    return { displayName: saved.displayName, color: saved.avatarColor };
  } catch {
    return { displayName: mockMe.displayName, color: DEFAULT_AVATAR_COLOR };
  }
}

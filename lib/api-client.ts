// 前端呼叫 /api/* 的共用小工具：把統一的錯誤格式轉成可顯示的中文訊息。owner：B
// Mock 模式（本機沒有 .env.local）時不打 API，改回傳假資料，見 lib/mock-mode.ts。
import { MOCK_INVITE_CODE, MOCK_MODE, MOCK_PROJECT_ID, mockMembers } from "@/lib/mock-mode";
import {
  MOCK_PROFILE_COOKIE,
  mockCreateChannel,
  mockMyTasks,
  mockSendMessage,
} from "@/lib/mock-week2";

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const postJson = <T>(url: string, body?: unknown) => request<T>("POST", url, body ?? {});
export const putJson = <T>(url: string, body: unknown) => request<T>("PUT", url, body);
export const patchJson = <T>(url: string, body: unknown) => request<T>("PATCH", url, body);
export const getJson = <T>(url: string) => request<T>("GET", url);

async function request<T>(
  method: "GET" | "POST" | "PUT" | "PATCH",
  url: string,
  body?: unknown,
): Promise<T> {
  if (MOCK_MODE) return (await mockRequest(url, body)) as T;
  let res: Response;
  try {
    res = await fetch(
      url,
      method === "GET"
        ? { cache: "no-store" }
        : {
            method,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          },
    );
  } catch {
    throw new ApiClientError(0, "NETWORK", "網路連線失敗，請檢查網路後再試");
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string } } | null)?.error;
    throw new ApiClientError(
      res.status,
      err?.code ?? "UNKNOWN",
      err?.message ?? "發生未知的錯誤，請稍後再試",
    );
  }
  return data as T;
}

/** Mock 模式下 B 會呼叫的 API */
async function mockRequest(url: string, body: unknown): Promise<unknown> {
  await new Promise((r) => setTimeout(r, 400)); // 讓 loading 狀態看得到
  const path = new URL(url, "http://mock").pathname;

  if (path === "/api/profile") {
    document.cookie = `${MOCK_PROFILE_COOKIE}=${encodeURIComponent(JSON.stringify(body))}; path=/; samesite=lax`;
    return { profile: body };
  }
  if (path === "/api/tasks/mine") return { tasks: mockMyTasks };
  if (/^\/api\/projects\/[^/]+\/channels$/.test(path)) {
    return mockCreateChannel(body as Parameters<typeof mockCreateChannel>[0]);
  }
  const send = /^\/api\/projects\/[^/]+\/channels\/([^/]+)\/messages$/.exec(path);
  if (send) return mockSendMessage(send[1]!, (body as { content: string }).content);

  if (path === "/api/projects") {
    return { project: { id: MOCK_PROJECT_ID }, member: mockMembers[0] };
  }
  if (/^\/api\/projects\/[^/]+\/invites$/.test(path)) {
    return { code: MOCK_INVITE_CODE, url: `/join/${MOCK_INVITE_CODE}` };
  }
  const join = /^\/api\/join\/([^/]+)$/.exec(path);
  if (join) {
    const code = decodeURIComponent(join[1]!).toUpperCase();
    if (code.startsWith("BAD")) {
      throw new ApiClientError(404, "INVITE_INVALID", "邀請連結不存在或已過期");
    }
    if (code.startsWith("FULL")) throw new ApiClientError(409, "PROJECT_FULL", "專題人數已滿");
    return { projectId: MOCK_PROJECT_ID, member: mockMembers[1] };
  }
  throw new ApiClientError(501, "NOT_IMPLEMENTED", `Mock 模式沒有提供 ${path}`);
}

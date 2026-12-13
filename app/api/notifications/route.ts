// GET /api/notifications?projectId=&limit= — 我的通知（新到舊）＋未讀數
// owner: D（W2）｜spec-changes #34
// 前端也可以直接用 Supabase client 讀 notifications（RLS 只回自己的）並訂閱 Realtime；
// 這支 API 給不想自己組查詢的頁面用。
import { requireMember, requireUser } from "@/lib/api/auth";
import { handle, json } from "@/lib/api/http";
import { id } from "@/lib/schemas/common";
import { Notification, NotificationList } from "@/lib/schemas/week2-notifications";
import { createClient } from "@/lib/supabase/server";
import { z } from "zod";

const Query = z.object({
  projectId: id.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export const GET = handle(async (req: Request) => {
  const user = await requireUser();
  const url = new URL(req.url);
  const query = Query.parse({
    projectId: url.searchParams.get("projectId") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined,
  });
  if (query.projectId) await requireMember(query.projectId, user);

  // RLS 只會回傳登入者自己的通知
  const db = await createClient();
  let list = db
    .from("notifications")
    .select("id, project_id, kind, title, body, link, created_at, read_at")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(query.limit);
  let unread = db
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .is("read_at", null);
  if (query.projectId) {
    list = list.eq("project_id", query.projectId);
    unread = unread.eq("project_id", query.projectId);
  }
  const [rows, count] = await Promise.all([list, unread]);
  if (rows.error) throw rows.error;
  if (count.error) throw count.error;

  return json(
    NotificationList.parse({
      notifications: (rows.data ?? []).map((n) =>
        Notification.parse({
          id: n.id,
          projectId: n.project_id,
          kind: n.kind,
          title: n.title,
          body: n.body,
          link: n.link,
          createdAt: n.created_at,
          readAt: n.read_at,
        }),
      ),
      unreadCount: count.count ?? 0,
    }),
  );
});

import { redirect } from "next/navigation";

// owner：B。沒有專題首頁：進專題一律先到個人頁（成員、邀請、刪除專題在「其他」）
export default async function Page({ params }: { params: Promise<{ pid: string }> }) {
  const { pid } = await params;
  redirect(`/p/${encodeURIComponent(pid)}/personal`);
}

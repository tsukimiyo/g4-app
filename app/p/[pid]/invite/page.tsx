import { InvitePanel } from "./InvitePanel";

// owner：B（W1）。邀請 QR Code 由既有連結在瀏覽器端產生。
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ pid: string }>;
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const { pid } = await params;
  const { from } = await searchParams;
  // 剛建立專題時從這裡進來，返回回專題一覽；平常從「其他」進來
  return <InvitePanel pid={pid} fromNew={from === "new"} />;
}

import { InvitePanel } from "./InvitePanel";

// owner：B（W1）。QR code 在 12/2–12/6 加上（qrcode 套件，要先問過人類）。
export default async function Page({ params }: { params: Promise<{ pid: string }> }) {
  const { pid } = await params;
  return <InvitePanel pid={pid} />;
}

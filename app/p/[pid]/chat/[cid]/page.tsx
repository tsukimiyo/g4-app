import { ChatRoom } from "@/components/chat/ChatRoom";

// owner：B（W2）
export default async function Page({ params }: { params: Promise<{ pid: string; cid: string }> }) {
  const { pid, cid } = await params;
  return <ChatRoom key={`${pid}:${cid}`} pid={pid} cid={cid} />;
}

import { PeerReviewPage } from "@/components/peer/PeerReviewPage";

// owner：A（W3）｜12/19（D）：期末互評（0–10 分＋選填評語，含自評；只有助教看得到）
export default async function Page({ params }: { params: Promise<{ pid: string }> }) {
  const { pid } = await params;
  return <PeerReviewPage pid={pid} />;
}

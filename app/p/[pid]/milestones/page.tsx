import { MilestoneView } from "@/components/milestone/MilestoneView";

// owner: A | Week 2
export default async function Page({ params }: { params: Promise<{ pid: string }> }) {
  const { pid } = await params;
  return <MilestoneView key={pid} pid={pid} mode="list" />;
}

// owner: A | Week 2 project personal dashboard.
import { PersonalDashboard } from "@/components/dashboard/PersonalDashboard";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ pid: string }>;
  searchParams: Promise<{ member?: string }>;
}) {
  const { pid } = await params;
  const query = await searchParams;
  const memberId = pid === "demo" && typeof query.member === "string" ? query.member : "";
  return <PersonalDashboard key={`${pid}:${memberId}`} pid={pid} initialMemberId={memberId} />;
}

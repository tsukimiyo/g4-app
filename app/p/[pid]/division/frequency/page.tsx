"use client";

// owner: A | Week 1 compatibility route.
import { use } from "react";
import { FrequencyPage } from "@/components/division/FrequencyPage";

type PageProps = {
  params: Promise<{
    pid: string;
  }>;

  searchParams: Promise<{
    draftId?: string | string[];
  }>;
};

export default function Page({ params, searchParams }: PageProps) {
  const { pid } = use(params);
  const query = use(searchParams);
  const draftId = typeof query.draftId === "string" ? query.draftId : undefined;
  return <FrequencyPage key={`${pid}:${draftId ?? ""}`} pid={pid} draftId={draftId} />;
}

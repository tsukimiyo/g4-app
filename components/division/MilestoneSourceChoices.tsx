"use client";

// owner: A | Discussion does not require an editing lease.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Banner, Button } from "@/components/ui";
import { discussionPath, openMockMilestoneDiscussion } from "./milestone-discussion";
import { errorMessage, openMilestoneDiscussion } from "./week2-milestone-api";

export type NewTaskSource = "manual" | "transcript" | "chat";

export function MilestoneSourceChoices({
  pid,
  mid,
  milestoneName,
  mock,
  disabled = false,
  unsaved = false,
  onSelect,
  onBusy,
}: {
  pid: string;
  mid: string;
  milestoneName: string;
  mock: boolean;
  disabled?: boolean;
  unsaved?: boolean;
  onSelect: (source: NewTaskSource) => void;
  onBusy?: (busy: boolean) => void;
}) {
  const router = useRouter();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const running = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function openDiscussion() {
    if (disabled || unsaved || running.current) return;
    running.current = true;
    setOpening(true);
    setError("");
    onBusy?.(true);
    try {
      const result = mock
        ? openMockMilestoneDiscussion(mid, milestoneName)
        : await openMilestoneDiscussion({ pid, mid });
      if (!mounted.current) return;
      // If returning from an editing stage, route unmount releases that lease.
      // Do not call finish(): finish means the draft was activated by the server.
      router.push(discussionPath(pid, result.channel.id));
    } catch (cause) {
      if (!mounted.current) return;
      setError(errorMessage(cause));
      running.current = false;
      setOpening(false);
      onBusy?.(false);
    }
  }

  return (
    <div className="space-y-3">
      <Button
        block
        variant="ghost"
        loading={opening}
        disabled={disabled || unsaved}
        onClick={() => void openDiscussion()}
      >
        {opening ? "正在開啟討論聊天室…" : "現在討論　›"}
      </Button>
      <Button
        block
        variant="ghost"
        disabled={disabled || unsaved || opening}
        onClick={() => onSelect("chat")}
      >
        聊天室匯入　›
      </Button>
      <Button
        block
        variant="ghost"
        disabled={disabled || unsaved || opening}
        onClick={() => onSelect("transcript")}
      >
        逐字稿匯入　›
      </Button>
      <Button
        block
        variant="ghost"
        disabled={disabled || opening}
        onClick={() => onSelect("manual")}
      >
        手動輸入　›
      </Button>
      {error && (
        <Banner tone="danger" title="無法開啟討論聊天室">
          {error}
        </Banner>
      )}
    </div>
  );
}

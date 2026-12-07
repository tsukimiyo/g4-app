"use client";

// owner: A | Discussion does not require an editing lease.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Banner, Button } from "@/components/ui";
import { discussionPath, openMockMilestoneDiscussion } from "./milestone-discussion";
import { errorMessage, openMilestoneDiscussion } from "./week2-milestone-api";

export type NewTaskSource = "manual" | "transcript" | "chat";

/** 「現在討論」：開啟這個 Milestone 的討論分工聊天室，不需要編輯權 */
export function DiscussionButton({
  pid,
  mid,
  milestoneName,
  mock,
  disabled = false,
  onBusy,
}: {
  pid: string;
  mid: string;
  milestoneName: string;
  mock: boolean;
  disabled?: boolean;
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
    if (disabled || running.current) return;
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
    <>
      <Button
        block
        variant="ghost"
        loading={opening}
        disabled={disabled}
        onClick={() => void openDiscussion()}
      >
        {opening ? "正在開啟討論聊天室…" : "現在討論　›"}
      </Button>
      {error && (
        <Banner tone="danger" title="無法開啟討論聊天室">
          {error}
        </Banner>
      )}
    </>
  );
}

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
  const [opening, setOpening] = useState(false);
  return (
    <div className="space-y-3">
      <DiscussionButton
        pid={pid}
        mid={mid}
        milestoneName={milestoneName}
        mock={mock}
        disabled={disabled || unsaved}
        onBusy={(busy) => {
          setOpening(busy);
          onBusy?.(busy);
        }}
      />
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
    </div>
  );
}

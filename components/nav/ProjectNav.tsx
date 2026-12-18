"use client";

// 專題內的底部導覽列：個人／里程碑／聊天／其他；有新通知時紅點在「個人」，有新訊息時在「聊天」。owner：B
import { usePathname, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from "react";
import { countUnreadMessages } from "@/components/chat/chat-data";
import {
  countNewNotifications,
  rememberPersonalSeen,
} from "@/components/notifications/notification-data";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import { TestProjectBanner } from "@/components/time-machine/TestProjectBanner";
import { BottomNav } from "./BottomNav";
import { ChatIcon, FlagIcon, MoreIcon, PersonIcon } from "./icons";
import { projectTab, type ProjectTab } from "./project-tabs";

export function ProjectShell({ pid, children }: { pid: string; children: ReactNode }) {
  const router = useRouter();
  const tab = projectTab(usePathname());
  // 導覽列的高度給頁面用（--project-nav-h）：頁面底部固定的按鈕列要停在導覽列上方
  const navRef = useRef<HTMLDivElement>(null);
  const [navHeight, setNavHeight] = useState(0);
  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setNavHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, [tab]);
  if (!tab) return children;

  // 個人頁（A）的返回鍵連到 /p/[pid]，那裡會轉回個人頁，等於回不去，所以在這裡改成回專題一覽。
  // A 把 PersonalDashboard 的 href 改成 "/projects" 之後，這段就可以刪掉。
  function personalBackToHome(e: MouseEvent<HTMLDivElement>) {
    if (tab !== "personal" || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const link = e.target instanceof Element ? e.target.closest("a") : null;
    if (link?.getAttribute("href") !== `/p/${encodeURIComponent(pid)}`) return;
    e.preventDefault();
    router.push("/projects");
  }

  return (
    <div
      className="flex min-h-dvh flex-col"
      style={{ "--project-nav-h": `${navHeight}px` } as CSSProperties}
    >
      {/* D（12/8 決議）：測試專題才會出現「已快轉…」提示 */}
      <TestProjectBanner pid={pid} />
      {/* 各頁的 main 自己設了 min-h-dvh，加上導覽列會多出一段捲動，所以在這裡取消 */}
      <div
        className="flex flex-1 flex-col [&>main]:min-h-0! [&>main]:flex-1"
        onClickCapture={personalBackToHome}
      >
        {children}
      </div>
      <div ref={navRef} className="sticky bottom-0 z-20">
        <ProjectNav pid={pid} tab={tab} />
      </div>
    </div>
  );
}

function ProjectNav({ pid, tab }: { pid: string; tab: ProjectTab }) {
  const [news, setNews] = useState(0);
  const [messages, setMessages] = useState(0);

  const reloadNews = useCallback(() => {
    // 人就在個人頁：視為已經看到
    if (tab === "personal") rememberPersonalSeen(pid);
    return countNewNotifications(pid).then(setNews);
  }, [pid, tab]);
  const reloadMessages = useCallback(() => countUnreadMessages(pid).then(setMessages), [pid]);
  useEffect(() => void reloadNews(), [reloadNews]);
  useEffect(() => void reloadMessages(), [reloadMessages]);
  useLiveRefresh([{ table: "notifications", filter: `project_id=eq.${pid}` }], reloadNews);
  // 12/19：有新聊天室（自己被加進去）也要跳紅點
  useLiveRefresh(
    [
      { table: "messages", filter: `project_id=eq.${pid}` },
      { table: "channel_members", filter: `project_id=eq.${pid}` },
    ],
    reloadMessages,
  );

  const base = `/p/${encodeURIComponent(pid)}`;
  return (
    <BottomNav
      label="專題選單"
      items={[
        {
          href: `${base}/personal`,
          label: "個人",
          icon: <PersonIcon />,
          active: tab === "personal",
          badge: tab === "personal" ? 0 : news,
        },
        {
          href: `${base}/milestones`,
          label: "里程碑",
          icon: <FlagIcon />,
          active: tab === "milestones",
        },
        {
          href: `${base}/chat`,
          label: "聊天",
          icon: <ChatIcon />,
          active: tab === "chat",
          badge: messages,
        },
        { href: `${base}/other`, label: "其他", icon: <MoreIcon />, active: tab === "other" },
      ]}
    />
  );
}

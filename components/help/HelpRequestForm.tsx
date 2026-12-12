"use client";

import { useRef, useState } from "react";
import { Banner, Button, Card, Field, Textarea } from "@/components/ui";
import { loadMilestones } from "@/components/milestone/milestone-data";
import type { ReportData } from "@/components/report/report-data";
import { createHelp, hasHelpRequest, loadHelp } from "./help-data";
import { isMilestoneDemo } from "@/components/milestone/milestone-data";
import { createMockHelp } from "./mock-help";

export function HelpRequestForm({
  pid,
  data,
  onBack,
  onSent,
}: {
  pid: string;
  data: ReportData;
  onBack: () => void;
  onSent: () => void;
}) {
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  async function submit() {
    if (busy.current || !content.trim()) return;
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      if (!isMilestoneDemo(pid)) {
        if (hasHelpRequest(await loadHelp(pid), data.task.id))
          throw new Error("此任務已有求助紀錄，請返回個人頁查看。");
        await createHelp(data.task.id, content);
        onSent();
        return;
      }
      const project = await loadMilestones(pid);
      const task = project.tasks.find((t) => t.id === data.task.id);
      if (!task || task.progress === 100) throw new Error("此任務已不存在或已完工。");
      createMockHelp({
        taskId: task.id,
        milestoneId: task.milestoneId,
        taskTitle: task.title,
        milestoneName: data.task.milestoneName ?? "",
        requesterId: data.member.id,
        content,
        memberIds: project.members.map((m) => m.id),
        assigneeIds: task.assigneeIds,
      });
      onSent();
    } catch (err) {
      setError(err instanceof Error ? err.message : "求助失敗，請重試。");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  return (
    <main className="mx-auto min-h-dvh w-full max-w-[480px] bg-surface text-ink">
      <header className="flex items-center gap-3 border-b border-line px-5 py-4">
        <button
          type="button"
          aria-label="返回回報頁"
          disabled={saving}
          onClick={onBack}
          className="text-2xl leading-none"
        >
          ‹
        </button>
        <h1 className="text-2xl font-bold">我需要協助</h1>
      </header>
      <form
        className="space-y-3 px-5 py-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Card className="space-y-1 p-4">
          <h2 className="text-base font-bold">{data.task.title}</h2>
          <p className="text-xs text-ink-muted">{data.task.milestoneName}</p>
        </Card>
        {error && (
          <Banner tone="danger" title="無法送出求助">
            {error}
          </Banner>
        )}
        <Field label="需要甚麼協助" htmlFor="help-content">
          <Textarea
            id="help-content"
            rows={5}
            required
            maxLength={500}
            value={content}
            disabled={saving}
            placeholder="簡述目前困難，或需要組員幫的部分"
            onChange={(e) => setContent(e.target.value)}
          />
        </Field>
        <Button
          type="submit"
          block
          loading={saving}
          disabled={!content.trim()}
          className="min-h-11"
        >
          送出求助
        </Button>
      </form>
    </main>
  );
}

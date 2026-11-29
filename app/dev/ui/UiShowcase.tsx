"use client";
// 共用元件的畫面範例（假資料來自 mocks/）。owner：B
import { useState } from "react";
import {
  Avatar,
  AvatarList,
  Banner,
  Button,
  Card,
  Field,
  Input,
  MemberName,
  Note,
  OptionButton,
  PROGRESS_LEVELS,
  ProgressBar,
  ProgressChip,
  Segmented,
  SectionLabel,
  Tag,
  Textarea,
} from "@/components/ui";
import membersMock from "@/mocks/members.json";

const members = membersMock.members;

const FREQUENCIES = [
  { value: 3, label: "每 3 天" },
  { value: 7, label: "每週" },
  { value: 14, label: "每 2 週" },
];

export function UiShowcase() {
  const [days, setDays] = useState<number | null>(7);
  const [picked, setPicked] = useState<string[]>([members[4]!.id]);
  const [loading, setLoading] = useState(false);
  const [title, setTitle] = useState("");

  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <main className="space-y-2 p-4 pb-16">
      <h1 className="text-xl font-bold">共用元件</h1>
      <Note>
        import {"{ Button, Card, … }"} from &quot;@/components/ui&quot;。每個元件的用法寫在
        components/ui/ 各檔案開頭。
      </Note>

      <SectionLabel>Button</SectionLabel>
      <div className="flex flex-wrap gap-2">
        <Button>送出給全組確認</Button>
        <Button variant="ghost">提出修改</Button>
        <Button variant="danger">刪除任務</Button>
        <Button disabled>停用</Button>
        <Button
          loading={loading}
          onClick={() => {
            setLoading(true);
            setTimeout(() => setLoading(false), 1500);
          }}
        >
          {loading ? "送出中…" : "點我看 loading"}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost">
          ＋ 新增任務
        </Button>
        <Button size="sm" variant="warn">
          未指派 ＋
        </Button>
      </div>
      <Button block>block：整排寬</Button>

      <SectionLabel>Banner</SectionLabel>
      <Banner tone="warn" title="分工還不完整">
        冠廷 還沒有分配到工作
        <br />
        「錄 demo 影片」還沒有負責人
      </Banner>
      <Banner tone="danger" title="Agent 已介入">
        倒數結束，已通知助教。
      </Banner>
      <Banner tone="ok" title="每個人都有分配到工作" />

      <SectionLabel>Avatar／MemberName／AvatarList</SectionLabel>
      <div className="flex items-center gap-3">
        {(["xs", "sm", "md", "lg"] as const).map((s) => (
          <Avatar key={s} member={members[0]!} size={s} labelled />
        ))}
        <Avatar member={members[1]!} size="lg" ring labelled />
      </div>
      <div className="flex flex-wrap gap-4">
        <MemberName member={members[2]!} />
        <MemberName member={members[3]!} part="負責剪接" />
      </div>
      <AvatarList
        items={members.map((m, i) => ({
          member: m,
          label: i < 2 ? m.displayName : "等待中",
          dimmed: i >= 2,
        }))}
      />

      <SectionLabel>Tag</SectionLabel>
      <div className="flex flex-wrap gap-2">
        <Tag tone="warn">沒有工作</Tag>
        <Tag tone="ok">已確認</Tag>
        <Tag tone="danger">逾期</Tag>
        <Tag>只有你看得到</Tag>
        <Tag tone="pending">尚未回報</Tag>
      </div>

      <SectionLabel>ProgressChip／ProgressBar</SectionLabel>
      <div className="flex flex-wrap gap-1.5">
        {PROGRESS_LEVELS.map((l) => (
          <ProgressChip key={l.value} value={l.value} />
        ))}
        <ProgressChip value={null} />
      </div>
      <ProgressChip value={50} size="lg" />
      <ProgressBar value={50} />
      <ProgressBar value={90} />

      <SectionLabel>Card＋分工表的組合（給 A 參考，不是 DivisionEditor 本身）</SectionLabel>
      <Card>
        <div className="flex items-start justify-between gap-2.5 border-b border-dashed border-line py-2.5">
          <div className="min-w-0 flex-1">
            <b className="block text-sm">整理教授 feedback</b>
            <small className="text-xs text-ink-muted">截止 12/4</small>
          </div>
          <MemberName member={members[0]!} />
        </div>
        <div className="-mx-3 flex items-start justify-between gap-2.5 rounded-md bg-changed px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <b className="block text-sm">錄 demo 影片</b>
            <small className="text-xs text-ink-muted">截止 12/4｜bg-changed 標出剛變更的列</small>
          </div>
          <Button size="sm" variant="warn">
            未指派 ＋
          </Button>
        </div>
        <div className="mt-2.5">
          <Button size="sm" variant="ghost">
            ＋ 新增任務
          </Button>
        </div>
      </Card>

      <SectionLabel>OptionButton（多選：點擊切換）</SectionLabel>
      {members.map((m, i) => {
        const none = i === 4;
        return (
          <OptionButton
            key={m.id}
            leading={<Avatar member={m} />}
            title={m.displayName}
            description={none ? "目前沒有工作" : "已負責 1 項任務"}
            trailing={none ? <Tag tone="warn">沒有工作</Tag> : undefined}
            selected={picked.includes(m.id)}
            onClick={() => toggle(m.id)}
          />
        );
      })}
      <OptionButton title="匯入討論逐字稿" description="上傳 .txt，AI 排出初步分工" />

      <SectionLabel>Segmented</SectionLabel>
      <Segmented label="回報頻率" options={FREQUENCIES} value={days} onChange={setDays} />
      <Note>目前選的值：{days ?? "未選"}</Note>

      <SectionLabel>Field／Input／Textarea</SectionLabel>
      <Card>
        <Field label="任務名稱" htmlFor="demo-title" hint="最多 40 字">
          <Input
            id="demo-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例如：錄 demo 影片"
          />
        </Field>
        <Field label="截止日" htmlFor="demo-deadline" error="截止日不能晚於最終截止日">
          <Input id="demo-deadline" type="date" defaultValue="2026-12-25" aria-invalid />
        </Field>
        <Field label="提出修改的原因" htmlFor="demo-comment">
          <Textarea id="demo-comment" rows={3} />
        </Field>
      </Card>
    </main>
  );
}

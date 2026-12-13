"use client";

// 建立專題：專題名稱、人數、最終截止日、助教信箱 → POST /api/projects。owner：B（W1）
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { Field } from "@/components/nav/labels";
import { Banner, Button, Input, Textarea } from "@/components/ui";
import { ApiClientError, postJson } from "@/lib/api-client";
import { CreateProjectInput } from "@/lib/schemas/api";
import { todayInTaipei } from "@/lib/time";

// 表單不問課程和組別，但 API 與資料庫（C）還是必填，先送固定文字；畫面上不顯示這兩欄
const NOT_ASKED = { course: "未填寫", teamName: "未填寫" };
const AskedInput = CreateProjectInput.omit({ course: true, teamName: true });
type FormInput = z.input<typeof AskedInput>;
type FormOutput = z.output<typeof AskedInput>;

/** 台北時間的明天：最終截止日最早只能選這天（必須晚於建立專題的當下） */
function tomorrowInTaipei(): string {
  return todayInTaipei(new Date(Date.now() + 86_400_000));
}

// 在共用 schema 上多加一條前端檢查，不另外定義型別
const FormSchema = AskedInput.refine((v) => v.finalDeadline > todayInTaipei(), {
  path: ["finalDeadline"],
  message: "DEADLINE_NOT_FUTURE",
});

/** 用逗號、分號、空白或換行分隔的 Email → 陣列 */
function parseEmails(value: unknown): string[] {
  return String(value ?? "")
    .split(/[,;，；\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const messages: Record<keyof FormInput, string> = {
  title: "請填專題名稱（60 字以內）",
  memberCount: "人數請填 2～10 的整數",
  finalDeadline: "請選擇最終截止日",
  taEmails: "助教信箱格式不正確（最多 5 個）",
  displayName: "請填你的顯示名稱（20 字以內）",
  isTest: "測試專題設定有誤",
};

export function NewProjectForm({ displayName }: { displayName: string }) {
  const router = useRouter();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(FormSchema),
    defaultValues: { taEmails: [], displayName, isTest: false },
  });

  const errorOf = (name: keyof FormInput) => {
    const e = errors[name];
    if (!e) return undefined;
    if (name === "finalDeadline" && e.message === "DEADLINE_NOT_FUTURE") {
      return "最終截止日要晚於今天";
    }
    return messages[name];
  };

  async function onSubmit(values: FormOutput) {
    setSubmitError(null);
    try {
      const { project } = await postJson<{ project: { id: string } }>("/api/projects", {
        ...NOT_ASKED,
        ...values,
      });
      router.replace(`/p/${project.id}/invite?from=new`);
    } catch (e) {
      if (e instanceof ApiClientError && e.status === 401) {
        router.push(`/login?next=${encodeURIComponent("/p/new")}`);
        return;
      }
      setSubmitError(e instanceof Error ? e.message : "建立失敗，請稍後再試");
    }
  }

  return (
    <main className="mx-auto w-full max-w-[480px] px-4 py-5">
      <Link
        href="/projects"
        className="-ml-1 inline-flex items-center gap-0.5 px-1 py-2 text-sm font-medium text-ink-muted hover:text-ink"
      >
        ‹ 專題一覽
      </Link>
      <h1 className="mt-1 mb-4 text-xl font-bold">建立專題</h1>

      {submitError && <Banner tone="danger" title={submitError} className="mb-3" />}

      <form onSubmit={handleSubmit(onSubmit)} noValidate>
        <Field label="專題名稱" htmlFor="title" error={errorOf("title")}>
          <Input id="title" aria-invalid={!!errors.title} {...register("title")} />
        </Field>
        <Field label="組員人數（含你）" htmlFor="memberCount" error={errorOf("memberCount")}>
          <Input
            id="memberCount"
            type="number"
            inputMode="numeric"
            min={2}
            max={10}
            aria-invalid={!!errors.memberCount}
            {...register("memberCount", { valueAsNumber: true })}
          />
        </Field>
        <Field label="最終截止日" htmlFor="finalDeadline" error={errorOf("finalDeadline")}>
          <Input
            id="finalDeadline"
            type="date"
            min={tomorrowInTaipei()}
            aria-invalid={!!errors.finalDeadline}
            {...register("finalDeadline")}
          />
        </Field>
        <Field label="助教 Email（選填）" htmlFor="taEmails" error={errorOf("taEmails")}>
          <Textarea
            id="taEmails"
            rows={2}
            placeholder="多個用逗號分隔"
            aria-invalid={!!errors.taEmails}
            {...register("taEmails", { setValueAs: parseEmails })}
          />
        </Field>
        <Field label="你的顯示名稱" htmlFor="displayName" error={errorOf("displayName")}>
          <Input
            id="displayName"
            autoComplete="nickname"
            aria-invalid={!!errors.displayName}
            {...register("displayName")}
          />
        </Field>
        {/* D（12/8 決議）：測試專題才有時光機；建立後不能改 */}
        <label className="mb-4 flex items-start gap-2 rounded-card border border-line p-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-4" {...register("isTest")} />
          <span>
            <span className="font-bold">這是測試專題</span>
            <span className="block text-xs text-ink-muted">
              可以用時光機快轉時間，給 demo 和測試用。不要給受試者使用；建立後不能修改。
              紅色事件逾時一樣會真的寄信給上面的助教 Email。
            </span>
          </span>
        </label>
        <Button type="submit" block loading={isSubmitting} className="mt-2">
          建立專題
        </Button>
      </form>
    </main>
  );
}

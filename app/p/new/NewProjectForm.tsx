"use client";

// 建立專題：課程、組別、專題名稱、最終截止日、助教信箱、你的姓名 → POST /api/projects。owner：B（W1）
// 12/19 組上決議：助教請全班各組使用 → 課程、組別加回來；助教信箱必填（寄期末貢獻表與互評）
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { NameFields } from "@/components/auth/NameFields";
import { Field } from "@/components/nav/labels";
import { Banner, Button, Input, Textarea } from "@/components/ui";
import { ApiClientError, postJson } from "@/lib/api-client";
import { joinName, splitName } from "@/lib/person-name";
import { CreateProjectInput } from "@/lib/schemas/api";
import { parseEmails } from "@/lib/parse-emails";
import { todayInTaipei } from "@/lib/time";

// 名字由 NameFields 另外管（姓氏＋名字），送出時再合成 displayName
const AskedInput = CreateProjectInput.omit({ displayName: true });
type FormInput = z.input<typeof AskedInput>;
type FormOutput = z.output<typeof AskedInput>;

/** 台北時間的明天：最終截止日最早只能選這天（必須晚於建立專題的當下） */
function tomorrowInTaipei(): string {
  return todayInTaipei(new Date(Date.now() + 86_400_000));
}

// 在共用 schema 上多加前端檢查，不另外定義型別
const FormSchema = AskedInput.refine((v) => v.finalDeadline > todayInTaipei(), {
  path: ["finalDeadline"],
  message: "DEADLINE_NOT_FUTURE",
}).refine((v) => (v.taEmails ?? []).length > 0, { path: ["taEmails"], message: "TA_REQUIRED" });

const messages: Record<keyof FormInput, string> = {
  course: "請填課程名稱（60 字以內）",
  teamName: "請填組別（40 字以內）",
  title: "請填專題名稱（60 字以內）",
  finalDeadline: "請選擇最終截止日",
  taEmails: "助教信箱格式不正確（最多 5 個）",
  isTest: "測試專題設定有誤",
};

export function NewProjectForm({ displayName }: { displayName: string }) {
  const router = useRouter();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [name, setName] = useState(() => splitName(displayName));
  const [nameError, setNameError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(FormSchema),
    defaultValues: { taEmails: [], isTest: false },
  });

  const errorOf = (field: keyof FormInput) => {
    const e = errors[field];
    if (!e) return undefined;
    if (field === "finalDeadline" && e.message === "DEADLINE_NOT_FUTURE") {
      return "最終截止日要晚於今天";
    }
    if (field === "taEmails" && e.message === "TA_REQUIRED") return "請至少填一個助教信箱";
    return messages[field];
  };

  function checkName(): string | null {
    const full = joinName(name.family, name.given);
    const ok = name.family.trim() && name.given.trim() && full.length <= 20;
    setNameError(ok ? null : "請填姓氏和名字（合計 20 字以內）");
    return ok ? full : null;
  }

  async function onSubmit(values: FormOutput) {
    const full = checkName();
    if (!full) return;
    setSubmitError(null);
    try {
      const { project } = await postJson<{ project: { id: string } }>("/api/projects", {
        ...values,
        displayName: full,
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

      <form onSubmit={handleSubmit(onSubmit, () => checkName())} noValidate>
        <Field label="課程名稱" htmlFor="course" error={errorOf("course")}>
          <Input id="course" aria-invalid={!!errors.course} {...register("course")} />
        </Field>
        <Field label="組別" htmlFor="teamName" error={errorOf("teamName")}>
          <Input
            id="teamName"
            placeholder="例如：第 4 組"
            aria-invalid={!!errors.teamName}
            {...register("teamName")}
          />
        </Field>
        <Field label="專題名稱" htmlFor="title" error={errorOf("title")}>
          <Input id="title" aria-invalid={!!errors.title} {...register("title")} />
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
        <Field label="助教 Email" htmlFor="taEmails" error={errorOf("taEmails")}>
          <Textarea
            id="taEmails"
            rows={2}
            placeholder="多個用逗號分隔"
            aria-invalid={!!errors.taEmails}
            {...register("taEmails", { setValueAs: parseEmails })}
          />
        </Field>
        <NameFields value={name} onChange={setName} error={nameError} />
        {/* D（12/8 決議）：測試專題才有時光機；建立後不能改 */}
        <label className="mb-4 flex items-start gap-2 rounded-card border border-line p-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-4" {...register("isTest")} />
          <span>
            <span className="font-bold">這是測試專題</span>
            <span className="block text-xs text-ink-muted">
              可以用時光機快轉時間，給 demo 和測試用。不要給受試者使用；建立後不能修改。
              AI 輔助協調逾時仍會寄信通知助教。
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

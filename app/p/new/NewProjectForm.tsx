"use client";

// 建立專題：課程、組名、專題名稱、人數、最終截止日、助教信箱 → POST /api/projects。owner：B（W1）
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { Banner, Button, Field, Input, Textarea } from "@/components/ui";
import { ApiClientError, postJson } from "@/lib/api-client";
import { CreateProjectInput } from "@/lib/schemas/api";
import { todayInTaipei } from "@/lib/time";

type FormInput = z.input<typeof CreateProjectInput>;
type FormOutput = z.output<typeof CreateProjectInput>;

/** 用逗號、分號、空白或換行分隔的 Email → 陣列 */
function parseEmails(value: unknown): string[] {
  return String(value ?? "")
    .split(/[,;，；\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const messages: Record<keyof FormInput, string> = {
  course: "請填課程名稱（60 字以內）",
  teamName: "請填組名（40 字以內）",
  title: "請填專題名稱（60 字以內）",
  memberCount: "人數請填 2～10 的整數",
  finalDeadline: "請選擇最終截止日",
  taEmails: "助教信箱格式不正確（最多 5 個）",
  displayName: "請填你的顯示名稱（20 字以內）",
};

export function NewProjectForm() {
  const router = useRouter();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(CreateProjectInput),
    defaultValues: { taEmails: [] },
  });

  const errorOf = (name: keyof FormInput) => (errors[name] ? messages[name] : undefined);

  async function onSubmit(values: FormOutput) {
    setSubmitError(null);
    try {
      const { project } = await postJson<{ project: { id: string } }>("/api/projects", values);
      router.push(`/p/${project.id}/invite`);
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
      <h1 className="mb-1 text-xl font-bold">建立專題</h1>
      <p className="mb-4 text-sm text-ink-muted">建立後會產生邀請連結，傳給組員就能加入。</p>

      {submitError && <Banner tone="danger" title={submitError} className="mb-3" />}

      <form onSubmit={handleSubmit(onSubmit)} noValidate>
        <Field label="課程" htmlFor="course" error={errorOf("course")}>
          <Input
            id="course"
            placeholder="例：多媒體設計"
            aria-invalid={!!errors.course}
            {...register("course")}
          />
        </Field>
        <Field label="組別" htmlFor="teamName" error={errorOf("teamName")}>
          <Input
            id="teamName"
            placeholder="例：第 4 組"
            aria-invalid={!!errors.teamName}
            {...register("teamName")}
          />
        </Field>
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
            min={todayInTaipei()}
            aria-invalid={!!errors.finalDeadline}
            {...register("finalDeadline")}
          />
        </Field>
        <Field
          label="助教 Email（選填）"
          htmlFor="taEmails"
          hint="可填多個，用逗號或換行分隔，最多 5 個。"
          error={errorOf("taEmails")}
        >
          <Textarea
            id="taEmails"
            rows={2}
            aria-invalid={!!errors.taEmails}
            {...register("taEmails", { setValueAs: parseEmails })}
          />
        </Field>
        <Field
          label="你的顯示名稱"
          htmlFor="displayName"
          hint="組員會看到這個名字。"
          error={errorOf("displayName")}
        >
          <Input
            id="displayName"
            autoComplete="nickname"
            aria-invalid={!!errors.displayName}
            {...register("displayName")}
          />
        </Field>
        <Button type="submit" block loading={isSubmitting} className="mt-2">
          建立專題
        </Button>
      </form>
    </main>
  );
}

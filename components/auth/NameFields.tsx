"use client";

// 姓氏＋名字兩個欄位（個人資料、建立專題、加入專題共用）。合起來的名字見 lib/person-name.ts
import { Field } from "@/components/nav/labels";
import { Input } from "@/components/ui";

export type NameValue = { family: string; given: string };

export function NameFields({
  value,
  onChange,
  error,
}: {
  value: NameValue;
  onChange: (next: NameValue) => void;
  error?: string | null;
}) {
  return (
    <div className="mb-3">
      <div className="grid grid-cols-2 gap-2">
        <Field label="姓氏" htmlFor="familyName" className="mb-0">
          <Input
            id="familyName"
            autoComplete="family-name"
            value={value.family}
            onChange={(e) => onChange({ ...value, family: e.target.value })}
            aria-invalid={!!error}
          />
        </Field>
        <Field label="名字" htmlFor="givenName" className="mb-0">
          <Input
            id="givenName"
            autoComplete="given-name"
            value={value.given}
            onChange={(e) => onChange({ ...value, given: e.target.value })}
            aria-invalid={!!error}
          />
        </Field>
      </div>
      {error ? (
        <p role="alert" className="mt-1 text-xs text-danger">
          {error}
        </p>
      ) : (
        <p className="mt-1 text-xs leading-normal text-ink-muted">
          請填真實姓名，會顯示在期末交給助教的貢獻表上。
        </p>
      )}
    </div>
  );
}

// 密碼＋再輸入一次（註冊、重設密碼共用）。owner：B
import { Field } from "@/components/nav/labels";
import { Input } from "@/components/ui";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/messages";

export function NewPasswordFields({
  label,
  password,
  confirm,
  onPassword,
  onConfirm,
}: {
  label: string;
  password: string;
  confirm: string;
  onPassword: (value: string) => void;
  onConfirm: (value: string) => void;
}) {
  const same = confirm.length > 0 && password === confirm;
  return (
    <>
      <Field label={label} htmlFor="password">
        <Input
          id="password"
          type="password"
          autoComplete="new-password"
          placeholder={`至少 ${MIN_PASSWORD_LENGTH} 個字`}
          value={password}
          onChange={(e) => onPassword(e.target.value)}
        />
      </Field>
      <Field
        label={`確認${label}`}
        htmlFor="confirm"
        hint={
          same ? (
            <span className="text-ok">✓ 密碼相同</span>
          ) : confirm ? (
            "兩次輸入的密碼還不一樣"
          ) : undefined
        }
      >
        <Input
          id="confirm"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => onConfirm(e.target.value)}
        />
      </Field>
    </>
  );
}

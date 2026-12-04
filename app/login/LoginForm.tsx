"use client";
import { useActionState } from "react";
import { login } from "@/app/actions/auth";
import { Logo } from "@/app/ui/Logo";
import { LangSwitch } from "@/app/ui/LangSwitch";
import { useT } from "@/lib/i18n/client";

export function LoginForm({ name }: { name: string }) {
  const [state, action, pending] = useActionState(login, undefined);
  const { t } = useT();
  return (
    <form action={action}>
      <div className="logo"><Logo size={40} />{name}</div>
      <label className="f"><span>{t("Username")}</span><input name="username" autoFocus autoComplete="username" required /></label>
      <label className="f"><span>{t("Password")}</span><input name="password" type="password" autoComplete="current-password" required /></label>
      {state?.error && <div className="msg err" style={{ margin: 0 }}>{state.error}</div>}
      <button disabled={pending} style={{ justifyContent: "center" }}>{pending ? t("Signing in…") : t("Sign in")}</button>
      <div style={{ display: "flex", justifyContent: "center" }}><LangSwitch light /></div>
    </form>
  );
}

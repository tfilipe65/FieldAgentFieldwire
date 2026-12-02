"use client";
import { useActionState } from "react";
import { login } from "@/app/actions/auth";
import { Logo } from "@/app/ui/Logo";

export function LoginForm({ name }: { name: string }) {
  const [state, action, pending] = useActionState(login, undefined);
  return (
    <form action={action}>
      <div className="logo"><Logo size={40} />{name}</div>
      <label className="f"><span>Username</span><input name="username" autoFocus autoComplete="username" required /></label>
      <label className="f"><span>Password</span><input name="password" type="password" autoComplete="current-password" required /></label>
      {state?.error && <div className="msg err" style={{ margin: 0 }}>{state.error}</div>}
      <button disabled={pending} style={{ justifyContent: "center" }}>{pending ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}

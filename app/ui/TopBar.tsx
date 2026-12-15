import Link from "next/link";
import { BRAND } from "@/lib/brand";
import { logout } from "@/app/actions/auth";
import type { User } from "@/lib/auth";
import { getT } from "@/lib/i18n/server";
import { Avatar } from "./bits";
import { Logo } from "./Logo";
import { ReloadButton } from "./ReloadButton";
import { LangSwitch } from "./LangSwitch";

export async function TopBar({ u }: { u: User }) {
  const { t } = await getT();
  return (
    <div className="page-head" style={{ background: "var(--nav)", borderColor: "var(--nav)", color: "#fff", padding: "10px 24px" }}>
      <Link href="/" className="row" style={{ textDecoration: "none", fontWeight: 700, fontSize: 16 }}>
        <Logo size={30} />{BRAND.name}
      </Link>
      <div className="row" style={{ marginLeft: "auto" }}>
        <ReloadButton />
        <LangSwitch />
        <Avatar name={u.name} /> <span>{u.name}</span>
        <form action={logout}><button className="ghost sm">{t("Sign out")}</button></form>
      </div>
    </div>
  );
}

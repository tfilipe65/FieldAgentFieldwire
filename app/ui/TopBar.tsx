import Link from "next/link";
import { BRAND } from "@/lib/brand";
import { logout } from "@/app/actions/auth";
import type { User } from "@/lib/auth";
import { Avatar } from "./bits";

export function TopBar({ u }: { u: User }) {
  return (
    <div className="page-head" style={{ background: "var(--nav)", borderColor: "var(--nav)", color: "#fff", padding: "10px 24px" }}>
      <Link href="/" className="row" style={{ textDecoration: "none", fontWeight: 700, fontSize: 16 }}>
        <span className="avatar" style={{ background: "var(--blue)", borderRadius: 6 }}>F</span>{BRAND.name}
      </Link>
      <div className="row" style={{ marginLeft: "auto" }}>
        <Avatar name={u.name} /> <span>{u.name}</span>
        <form action={logout}><button className="ghost sm">Sign out</button></form>
      </div>
    </div>
  );
}

import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { BRAND } from "@/lib/brand";
import { logout } from "@/app/actions/auth";
import { Avatar } from "@/app/ui/bits";
import { Logo } from "@/app/ui/Logo";
import { SideNav } from "./SideNav";

export default async function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { u, p, role } = await projectPage(id);
  return (
    <div className="shell">
      <aside className="side noprint">
        <Link href="/" className="brand"><Logo size={30} />{BRAND.short}</Link>
        <div className="proj"><small>Project</small><b>{p.name}</b></div>
        <SideNav base={`/projects/${p.id}`} isAdmin={role === "admin"} />
        <div className="me">
          <Avatar name={u.name} /><span>{u.name}</span>
          <form action={logout}><button>Sign out</button></form>
        </div>
      </aside>
      <div className="content">{children}</div>
    </div>
  );
}

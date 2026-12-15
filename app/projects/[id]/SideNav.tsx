"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/app/ui/Icon";
import { useT } from "@/lib/i18n/client";

const ITEMS = [
  { path: "", label: "Overview", icon: "overview" },
  { head: "Field" },
  { path: "/plans", label: "Plans", icon: "plans" },
  { path: "/tasks", label: "Tasks", icon: "tasks" },
  { path: "/photos", label: "Photos", icon: "photos" },
  { path: "/files", label: "Files", icon: "files" },
  { path: "/forms", label: "Forms", icon: "forms" },
  { head: "Project controls" },
  { path: "/schedule", label: "Schedule", icon: "schedule" },
  { path: "/milestones", label: "Milestones", icon: "milestones" },
  { path: "/budget", label: "Budget", icon: "budget" },
  { path: "/rfis", label: "RFIs", icon: "rfis" },
  { path: "/submittals", label: "Submittals", icon: "submittals" },
  { path: "/changes", label: "Variations", icon: "changes" },
  { path: "/meetings", label: "Meetings", icon: "meetings" },
  { path: "/trades", label: "Trades", icon: "trades" },
  { head: "Site log" },
  { path: "/safety", label: "Safety", icon: "safety" },
  { path: "/weather", label: "Weather", icon: "weather" },
  { sep: true },
  { path: "/messages", label: "Messages", icon: "messages" },
  { path: "/reports", label: "Reports", icon: "reports" },
  { path: "/team", label: "Team", icon: "team" },
  { path: "/settings", label: "Settings", icon: "settings", admin: true },
] as const;

export function SideNav({ base, isAdmin, alerts }: { base: string; isAdmin: boolean; alerts: Record<string, number> }) {
  const pathname = usePathname();
  const { t } = useT();
  return (
    <nav>
      <Link href="/" style={{ opacity: 0.7 }}><Icon name="back" /><span>{t("All projects")}</span></Link>
      <div className="sep" />
      {ITEMS.map((it, i) => {
        if ("sep" in it) return <div key={i} className="sep" />;
        if ("head" in it) return <div key={i} className="nav-head">{t(it.head)}</div>;
        if ("admin" in it && it.admin && !isAdmin) return null;
        const href = base + it.path;
        const on = it.path === "" ? pathname === base : pathname.startsWith(href);
        return (
          <Link key={it.label} href={href} className={on ? "on" : ""}><Icon name={it.icon} /><span>{t(it.label)}</span>{(alerts[it.path.slice(1)] ?? 0) > 0 && <b className="nbadge">{alerts[it.path.slice(1)]}</b>}</Link>
        );
      })}
    </nav>
  );
}

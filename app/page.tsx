import Link from "next/link";
import { requireUser, projectsFor } from "@/lib/auth";
import { q1 } from "@/lib/db";
import { SAMPLE_NAME } from "@/lib/seed";
import { createProject, loadSample } from "@/app/actions/projects";
import { getT } from "@/lib/i18n/server";
import type { TFn } from "@/lib/i18n/core";
import { TopBar } from "./ui/TopBar";
import { Flash, type SP } from "./ui/bits";

export default async function Home({ searchParams }: { searchParams: Promise<SP> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const { t } = await getT();
  const projects = await projectsFor(u);
  const active = projects.filter((p) => !p.archived);
  const archived = projects.filter((p) => p.archived);
  const owner = u.role === "ADMIN";
  const canSample = owner && !(await q1("SELECT 1 FROM projects WHERE name = $1", [SAMPLE_NAME]));
  return (
    <>
      <TopBar u={u} />
      <div className="main" style={{ maxWidth: 1200, margin: "0 auto" }}>
        <div className="spread" style={{ marginBottom: 16 }}>
          <h1>{t("Projects")}</h1>
          <div className="row">
            {canSample && (
              <form action={loadSample}>
                <button className="ghost" title={t("Adds a worked example project with plans, pins, tasks and a form")}>{t("Load sample project")}</button>
              </form>
            )}
            <Link className="btn ghost" href="/meetings">{t("Company meetings")}</Link>
            {owner && <Link className="btn" href="/?new=1">{t("+ New project")}</Link>}
          </div>
        </div>
        <Flash sp={sp} />
        {active.length === 0 && (
          <div className="empty">
            {owner ? t("No projects yet. Create one, or load the sample project to look around.") : t("You have not been added to any project yet. Ask a project admin to add you.")}
          </div>
        )}
        <div className="projects">
          {active.map((p) => <ProjectCard key={p.id} p={p} t={t} />)}
        </div>
        {archived.length > 0 && (
          <>
            <h2 style={{ margin: "26px 0 10px" }} className="muted">{t("Archived")}</h2>
            <div className="projects">{archived.map((p) => <ProjectCard key={p.id} p={p} t={t} />)}</div>
          </>
        )}
      </div>
      {owner && sp.new === "1" && (
        <div className="modal-bg">
          <form action={createProject} className="modal narrow">
            <h2>{t("New project")}</h2>
            <div className="stack">
              <label className="f"><span>{t("Project name *")}</span><input name="name" required autoFocus /></label>
              <label className="f"><span>{t("Code")}</span><input name="code" placeholder={t("e.g. 2026-015")} /></label>
              <label className="f"><span>{t("Address")}</span><input name="address" /></label>
              <label className="f"><span>{t("Description")}</span><textarea name="description" rows={3} /></label>
              <div className="row"><button>{t("Create project")}</button><Link className="btn ghost" href="/">{t("Cancel")}</Link></div>
            </div>
          </form>
        </div>
      )}
    </>
  );
}

function ProjectCard({ p, t }: { p: { id: number; name: string; code: string | null; address: string | null; open_tasks: number; plans: number; members: number; archived: boolean }; t: TFn }) {
  return (
    <Link href={`/projects/${p.id}`} className="pcard" style={p.archived ? { opacity: 0.65 } : undefined}>
      <div className="banner">{p.name}</div>
      <div className="body">
        <div className="muted small">{[p.code, p.address].filter(Boolean).join(" · ") || t("No address yet")}</div>
        <div className="stats">
          <span><b>{p.open_tasks}</b>{t("open tasks")}</span><span><b>{p.plans}</b>{t("plans")}</span><span><b>{p.members}</b>{t("people")}</span>
        </div>
      </div>
    </Link>
  );
}

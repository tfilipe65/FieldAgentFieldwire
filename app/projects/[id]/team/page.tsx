import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { q } from "@/lib/db";
import { ROLES } from "@/lib/status";
import { addMember, changeMyPassword, removeMember, setRole } from "@/app/actions/team";
import { Avatar, Flash, Hidden, sv, type SP } from "@/app/ui/bits";
import { ConfirmButton } from "@/app/ui/Confirm";
import { getT } from "@/lib/i18n/server";

export default async function Team({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { p, u, isAdmin } = await projectPage(id);
  const { t: tr } = await getT();
  const owners = await q<{ id: number; name: string; username: string }>("SELECT id, name, username FROM users WHERE role = 'ADMIN' AND active ORDER BY name");
  const team = await q<{ id: number; name: string; username: string; role: string }>(
    "SELECT u.id, u.name, u.username, m.role FROM project_members m JOIN users u ON u.id = m.user_id WHERE m.project_id = $1 AND u.active ORDER BY u.name", [p.id]);
  const others = isAdmin
    ? await q<{ id: number; name: string; username: string }>(
      "SELECT id, name, username FROM users WHERE active AND role <> 'ADMIN' AND id NOT IN (SELECT user_id FROM project_members WHERE project_id = $1) ORDER BY name", [p.id]) : [];
  const base = `/projects/${p.id}/team`;
  return (
    <>
      <div className="page-head">
        <h1>{tr("Team")}</h1><span className="muted">{tr("{n} people", { n: team.length + owners.filter((o) => !team.some((t) => t.id === o.id)).length })}</span>
        <div className="row" style={{ marginLeft: "auto" }}>
          <Link className="btn ghost" href={`${base}?pw=1`}>{tr("Change my password")}</Link>
          {isAdmin && <Link className="btn" href={`${base}?add=1`}>{tr("+ Add person")}</Link>}
        </div>
      </div>
      <div className="main">
        <Flash sp={sp} />
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="row small muted">{ROLES.map((r) => <span key={r.key}><b>{tr(r.label)}</b>: {tr(r.help)}</span>)}</div>
        </div>
        <table className="t">
          <thead><tr><th></th><th>{tr("Name")}</th><th>{tr("Username")}</th><th>{tr("Role")}</th><th></th></tr></thead>
          <tbody>
            {owners.filter((o) => !team.some((t) => t.id === o.id)).map((o) => (
              <tr key={o.id}><td><Avatar name={o.name} /></td><td><b>{o.name}</b></td><td className="muted">{o.username}</td><td><span className="chip">{tr("Account owner")}</span></td><td></td></tr>
            ))}
            {team.map((m) => (
              <tr key={m.id}>
                <td><Avatar name={m.name} /></td><td><b>{m.name}</b>{m.id === u.uid && <span className="muted"> {tr("(you)")}</span>}</td><td className="muted">{m.username}</td>
                <td>
                  {isAdmin ? (
                    <form action={setRole} className="row" style={{ gap: 6 }}>
                      <Hidden values={{ project_id: p.id, user_id: m.id }} />
                      <select name="role" defaultValue={m.role}>{ROLES.map((r) => <option key={r.key} value={r.key}>{tr(r.label)}</option>)}</select>
                      <button className="ghost sm">{tr("Save")}</button>
                    </form>
                  ) : <span className="chip">{tr(ROLES.find((r) => r.key === m.role)?.label ?? "")}</span>}
                </td>
                <td className="n">{isAdmin && m.id !== u.uid && (
                  <form action={removeMember}><Hidden values={{ project_id: p.id, user_id: m.id }} />
                    <ConfirmButton className="ghost sm" message={tr("Remove {name} from this project? Their tasks become unassigned.", { name: m.name })}>{tr("Remove")}</ConfirmButton></form>)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {isAdmin && sv(sp, "add") === "1" && (
        <div className="modal-bg">
          <form action={addMember} className="modal">
            <Hidden values={{ project_id: p.id }} />
            <h2>{tr("Add a person")}</h2>
            <div className="stack">
              {others.length > 0 && (
                <label className="f"><span>{tr("Someone who already has an account")}</span>
                  <select name="user_id" defaultValue=""><option value="">—</option>{others.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.username})</option>)}</select></label>
              )}
              <div className="muted small">{tr("…or create a new account for them:")}</div>
              <div className="fields">
                <label className="f"><span>{tr("Full name")}</span><input name="name" /></label>
                <label className="f"><span>{tr("Username")}</span><input name="username" autoComplete="off" /></label>
                <label className="f"><span>{tr("Password (min 4)")}</span><input name="password" type="text" autoComplete="off" /></label>
                <div className="muted small" style={{ gridColumn: "1 / -1" }}>{tr("Tell them to change it after their first sign-in: Team page, Change my password.")}</div>
              </div>
              <label className="f"><span>{tr("Role on this project")}</span>
                <select name="role" defaultValue="member">{ROLES.map((r) => <option key={r.key} value={r.key}>{tr(r.label)} — {tr(r.help)}</option>)}</select></label>
              <div className="row"><button>{tr("Add to project")}</button><Link className="btn ghost" href={base}>{tr("Cancel")}</Link></div>
            </div>
          </form>
        </div>
      )}
      {sv(sp, "pw") === "1" && (
        <div className="modal-bg">
          <form action={changeMyPassword} className="modal narrow">
            <Hidden values={{ project_id: p.id }} />
            <h2>{tr("Change my password")}</h2>
            <div className="stack">
              <label className="f"><span>{tr("Current password")}</span><input name="current" type="password" required autoComplete="current-password" /></label>
              <label className="f"><span>{tr("New password (min 4)")}</span><input name="new" type="password" required autoComplete="new-password" /></label>
              <div className="row"><button>{tr("Change password")}</button><Link className="btn ghost" href={base}>{tr("Cancel")}</Link></div>
            </div>
          </form>
        </div>
      )}
    </>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { createUser, deleteUser, resetPassword, setUserActive, unlockUser } from "@/app/actions/users";
import { Avatar, Flash, Hidden, sv, type SP } from "@/app/ui/bits";
import { ConfirmButton } from "@/app/ui/Confirm";
import { TopBar } from "@/app/ui/TopBar";
import { getT } from "@/lib/i18n/server";

type Row = { id: number; username: string; name: string; role: "ADMIN" | "USER"; active: boolean; locked: boolean; projects: string[] };

/** Accounts: the account owner creates people, sets a new password for someone who forgot theirs, and disables or enables an account. */
export default async function Users({ searchParams }: { searchParams: Promise<SP> }) {
  const u = await requireUser();
  if (u.role !== "ADMIN") notFound();
  const sp = await searchParams;
  const { t } = await getT();
  const users = await q<Row>(
    `SELECT u.id, u.username, u.name, u.role, u.active,
       EXISTS (SELECT 1 FROM login_failures f WHERE f.username = lower(u.username) AND f.locked_until > now()) AS locked,
       COALESCE(array_agg(p.name ORDER BY p.name) FILTER (WHERE p.id IS NOT NULL), '{}') AS projects
     FROM users u
     LEFT JOIN project_members m ON m.user_id = u.id
     LEFT JOIN projects p ON p.id = m.project_id
     GROUP BY u.id ORDER BY u.active DESC, u.name`);
  const resetting = sv(sp, "reset") ? users.find((x) => x.id === Number(sv(sp, "reset"))) : undefined;
  const pwDone = sv(sp, "pwdone") ? users.find((x) => x.id === Number(sv(sp, "pwdone"))) : undefined;
  return (
    <>
      <TopBar u={u} />
      <div className="main" style={{ maxWidth: 1200, margin: "0 auto" }}>
        <div className="spread" style={{ marginBottom: 16 }}>
          <h1>{t("Users")}</h1>
          <div className="row">
            <Link className="btn ghost" href="/">{t("Projects")}</Link>
            <Link className="btn" href="/users?add=1">{t("+ New user")}</Link>
          </div>
        </div>
        <Flash sp={sp} ok={pwDone ? "Password changed. Give the new password to the person; they can change it themselves on a project's Team page." : "Saved."} />
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="small muted">{t("A new person sees no projects until you add them: open a project, then Team, then Add person. A disabled account cannot sign in, but nothing is deleted; enable it again and everything is back.")}</div>
        </div>
        <table className="t">
          <thead><tr><th></th><th>{t("Name")}</th><th>{t("Username")}</th><th>{t("Projects")}</th><th>{t("Status")}</th><th></th></tr></thead>
          <tbody>
            {users.map((x) => (
              <tr key={x.id} style={x.active ? undefined : { opacity: 0.6 }}>
                <td><Avatar name={x.name} /></td>
                <td><b>{x.name}</b>{x.id === u.uid && <span className="muted"> {t("(you)")}</span>}{x.role === "ADMIN" && <> <span className="chip">{t("Account owner")}</span></>}</td>
                <td className="muted">{x.username}</td>
                <td className="small">{x.role === "ADMIN" ? <span className="muted">{t("All projects")}</span> : x.projects.length ? x.projects.join(", ") : <span className="muted">—</span>}</td>
                <td>{x.active ? <span className="chip">{t("Active")}</span> : <span className="chip">{t("Disabled")}</span>}{x.locked && <> <span className="chip" style={{ background: "#fde8e8", color: "#a12b2b" }} title={t("Too many wrong passwords. Locked for a few minutes.")}>{t("Locked")}</span></>}</td>
                <td className="n">
                  <div className="row" style={{ justifyContent: "flex-end", gap: 6 }}>
                    {x.locked && <form action={unlockUser}><Hidden values={{ user_id: x.id }} /><button className="ghost sm">{t("Unlock")}</button></form>}
                    <Link className="btn ghost sm" href={`/users?reset=${x.id}`}>{t("Reset password")}</Link>
                    {x.id !== u.uid && (
                      <form action={setUserActive}>
                        <Hidden values={{ user_id: x.id, active: x.active ? "0" : "1" }} />
                        {x.active
                          ? <ConfirmButton className="ghost sm" message={t("Disable {name}? They can no longer sign in. Nothing is deleted.", { name: x.name })}>{t("Disable")}</ConfirmButton>
                          : <button className="ghost sm">{t("Enable")}</button>}
                      </form>
                    )}
                    {!x.active && x.role !== "ADMIN" && (
                      <form action={deleteUser}>
                        <Hidden values={{ user_id: x.id }} />
                        <ConfirmButton className="ghost sm" message={t("Delete {name} for good? They disappear from the account list and from every project team. What they wrote or uploaded stays, without their name. This cannot be undone.", { name: x.name })}>{t("Delete")}</ConfirmButton>
                      </form>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {sp.add === "1" && (
        <div className="modal-bg">
          <form action={createUser} className="modal narrow">
            <h2>{t("New user")}</h2>
            <div className="stack">
              <label className="f"><span>{t("Full name")}</span><input name="name" required autoFocus /></label>
              <label className="f"><span>{t("Username")}</span><input name="username" required autoComplete="off" /></label>
              <label className="f"><span>{t("Password (min 4)")}</span><input name="password" type="text" required autoComplete="off" /></label>
              <div className="muted small">{t("Tell them to change it after their first sign-in: Team page, Change my password.")}</div>
              <div className="row"><button>{t("Create user")}</button><Link className="btn ghost" href="/users">{t("Cancel")}</Link></div>
            </div>
          </form>
        </div>
      )}
      {resetting && (
        <div className="modal-bg">
          <form action={resetPassword} className="modal narrow">
            <Hidden values={{ user_id: resetting.id }} />
            <h2>{t("Reset password")}</h2>
            <p><b>{resetting.name}</b> <span className="muted">({resetting.username})</span></p>
            <div className="stack">
              <label className="f"><span>{t("New password (min 4)")}</span><input name="password" type="text" required autoFocus autoComplete="off" /></label>
              <div className="muted small">{t("Tell them to change it after their first sign-in: Team page, Change my password.")}</div>
              <div className="row"><button>{t("Set new password")}</button><Link className="btn ghost" href="/users">{t("Cancel")}</Link></div>
            </div>
          </form>
        </div>
      )}
    </>
  );
}

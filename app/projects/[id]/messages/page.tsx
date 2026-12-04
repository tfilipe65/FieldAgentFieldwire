import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { q } from "@/lib/db";
import { dt } from "@/lib/fmt";
import { deleteMessage, postMessage } from "@/app/actions/tasks";
import { Avatar, Hidden } from "@/app/ui/bits";
import { getT } from "@/lib/i18n/server";

export default async function Messages({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { u, p, role } = await projectPage(id);
  const { t } = await getT();
  // project-wide messages and the messages on tasks, newest last, like a group chat
  const msgs = await q<{ id: number; body: string; created_at: string; user_id: number | null; name: string | null; task_id: number | null; task_number: number | null; task_title: string | null }>(
    `SELECT m.id, m.body, m.created_at, m.user_id, u.name, m.task_id, t.number AS task_number, t.title AS task_title
     FROM messages m LEFT JOIN users u ON u.id = m.user_id LEFT JOIN tasks t ON t.id = m.task_id
     WHERE m.project_id = $1 ORDER BY m.created_at DESC, m.id DESC LIMIT 100`, [p.id]);
  const back = `/projects/${p.id}/messages`;
  return (
    <>
      <div className="page-head"><h1>{t("Messages")}</h1><span className="muted">{t("Project chat, plus everything said on tasks")}</span></div>
      <div className="main" style={{ maxWidth: 780 }}>
        <form action={postMessage} className="card row" style={{ marginBottom: 16, alignItems: "flex-start" }}>
          <Hidden values={{ project_id: p.id, back }} />
          <textarea name="body" rows={2} placeholder={t("Message the whole project team")} required style={{ flex: 1 }} />
          <button>{t("Send")}</button>
        </form>
        <div className="msgs">
          {msgs.map((m) => (
            <div key={m.id} className="msg-item">
              <Avatar name={m.name} lg />
              <div className="bubble">
                <div className="who">
                  {m.name ?? t("Deleted user")} · {dt(m.created_at)}
                  {m.task_id && <> · {t("on")} <Link href={`/projects/${p.id}/tasks/${m.task_id}?tab=messages`}>#{m.task_number} {m.task_title}</Link></>}
                  {(m.user_id === u.uid || role === "admin") && (
                    <form action={deleteMessage} style={{ display: "inline" }}><Hidden values={{ project_id: p.id, id: m.id, back }} />{" "}<button className="link muted small">{t("delete")}</button></form>
                  )}
                </div>
                {m.body}
              </div>
            </div>
          ))}
          {msgs.length === 0 && <div className="empty">{t("No messages yet.")}</div>}
        </div>
      </div>
    </>
  );
}

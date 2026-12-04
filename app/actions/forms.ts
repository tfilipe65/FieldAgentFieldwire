"use server";
import { redirect } from "next/navigation";
import { q, q1, tx } from "@/lib/db";
import { projectAction } from "@/lib/auth";
import { fail } from "@/lib/fail";
import { s, id } from "@/lib/form";
import { logActivity } from "@/lib/activity";
import { FIELD_TYPES, type FieldDef } from "@/lib/seed";
import { today } from "@/lib/fmt";
import { getT } from "@/lib/i18n/server";

const TYPES = FIELD_TYPES.map((t) => t.key);

export async function createForm(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "edit");
  const { t } = await getT();
  const tpl = await q1<{ id: number; name: string; fields: FieldDef[] }>("SELECT id, name, fields FROM form_templates WHERE id = $1 AND project_id = $2", [id(fd, "template_id"), pid]);
  if (!tpl) fail(`/projects/${pid}/forms`, t("Choose a form type"));
  const taskId = id(fd, "task_id");
  const fid = await tx(async (c) => {
    const num = (await c.query<{ n: number }>("SELECT COALESCE(MAX(number),0)+1 AS n FROM forms WHERE project_id = $1", [pid])).rows[0].n;
    const data: Record<string, string> = {};
    for (const f of tpl.fields) if (f.type === "date" && /^(date|requested)$/.test(f.id)) data[f.id] = today();
    return (await c.query<{ id: number }>(
      `INSERT INTO forms (project_id, template_id, number, title, template_name, fields, data, task_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [pid, tpl.id, num, s(fd, "title") ?? `${tpl.name} ${today()}`, tpl.name, JSON.stringify(tpl.fields), JSON.stringify(data), taskId, u.uid])).rows[0].id;
  });
  await logActivity(pid, "form", fid, u.uid, "created form", tpl.name);
  redirect(`/projects/${pid}/forms/${fid}`);
}

export async function saveForm(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const fid = id(fd, "id")!;
  const { u } = await projectAction(pid, "edit");
  const { t } = await getT();
  const f = await q1<{ fields: FieldDef[]; status: string }>("SELECT fields, status FROM forms WHERE id = $1 AND project_id = $2", [fid, pid]);
  if (!f) throw new Error(t("Form not found"));
  const data: Record<string, string> = {};
  for (const fld of f.fields) {
    if (fld.type === "section") continue;
    data[fld.id] = fld.type === "checkbox" ? (fd.get(`f_${fld.id}`) ? "yes" : "") : String(fd.get(`f_${fld.id}`) ?? "").trim();
  }
  const submit = s(fd, "submit") === "1";
  await q("UPDATE forms SET title = COALESCE($3, title), data = $4, status = $5, task_id = $6, updated_at = now() WHERE id = $1 AND project_id = $2",
    [fid, pid, s(fd, "title"), JSON.stringify(data), submit ? "submitted" : "draft", id(fd, "task_id")]);
  await logActivity(pid, "form", fid, u.uid, submit ? "submitted form" : "saved form", s(fd, "title"));
  redirect(`/projects/${pid}/forms/${fid}?saved=1`);
}

export async function reopenForm(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "edit");
  await q("UPDATE forms SET status = 'draft' WHERE id = $1 AND project_id = $2", [id(fd, "id"), pid]);
  redirect(`/projects/${pid}/forms/${id(fd, "id")}`);
}

export async function deleteForm(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "edit");
  await q("DELETE FROM forms WHERE id = $1 AND project_id = $2", [id(fd, "id"), pid]);
  redirect(`/projects/${pid}/forms?saved=1`);
}

// ---------- template builder (project admins) ----------
export async function createTemplate(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "admin");
  const { t: tr } = await getT();
  const name = s(fd, "name");
  if (!name) fail(`/projects/${pid}/forms?tab=templates`, tr("Give the template a name"));
  const t = await q1<{ id: number }>("INSERT INTO form_templates (project_id, name, fields) VALUES ($1,$2,'[]') RETURNING id", [pid, name]);
  redirect(`/projects/${pid}/forms/templates/${t!.id}`);
}

export async function addTemplateField(fd: FormData) {
  const pid = id(fd, "project_id")!, tid = id(fd, "id")!;
  await projectAction(pid, "admin");
  const { t: tr } = await getT();
  const back = `/projects/${pid}/forms/templates/${tid}`;
  const label = s(fd, "label");
  const type = s(fd, "type") as FieldDef["type"] | null;
  if (!label || !type || !TYPES.includes(type)) fail(back, tr("Give the field a label and a type"));
  const t = await q1<{ fields: FieldDef[] }>("SELECT fields FROM form_templates WHERE id = $1 AND project_id = $2", [tid, pid]);
  if (!t) fail(back, tr("Template not found"));
  const options = (s(fd, "options") ?? "").split(/\r?\n|,/).map((x) => x.trim()).filter(Boolean);
  if (type === "dropdown" && options.length === 0) fail(back, tr("A dropdown needs at least one option (comma separated)"));
  const fid = "f" + Math.random().toString(36).slice(2, 8);
  const fields = [...t.fields, { id: fid, label, type, ...(type === "dropdown" ? { options } : {}) }];
  await q("UPDATE form_templates SET fields = $3 WHERE id = $1 AND project_id = $2", [tid, pid, JSON.stringify(fields)]);
  redirect(`${back}?saved=1`);
}

export async function moveTemplateField(fd: FormData) {
  const pid = id(fd, "project_id")!, tid = id(fd, "id")!;
  await projectAction(pid, "admin");
  const t = await q1<{ fields: FieldDef[] }>("SELECT fields FROM form_templates WHERE id = $1 AND project_id = $2", [tid, pid]);
  const fields = t?.fields ?? [];
  const i = fields.findIndex((f) => f.id === s(fd, "field"));
  const act = s(fd, "act");
  if (i >= 0) {
    if (act === "remove") fields.splice(i, 1);
    else { const j = act === "up" ? i - 1 : i + 1; if (j >= 0 && j < fields.length) [fields[i], fields[j]] = [fields[j], fields[i]]; }
    await q("UPDATE form_templates SET fields = $3 WHERE id = $1 AND project_id = $2", [tid, pid, JSON.stringify(fields)]);
  }
  redirect(`/projects/${pid}/forms/templates/${tid}`);
}

export async function renameTemplate(fd: FormData) {
  const pid = id(fd, "project_id")!, tid = id(fd, "id")!;
  await projectAction(pid, "admin");
  const name = s(fd, "name");
  if (name) await q("UPDATE form_templates SET name = $3 WHERE id = $1 AND project_id = $2", [tid, pid, name]);
  redirect(`/projects/${pid}/forms/templates/${tid}?saved=1`);
}

export async function deleteTemplate(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "admin");
  await q("DELETE FROM form_templates WHERE id = $1 AND project_id = $2", [id(fd, "id"), pid]);
  redirect(`/projects/${pid}/forms?tab=templates`);
}

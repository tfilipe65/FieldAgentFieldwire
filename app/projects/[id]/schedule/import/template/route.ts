import { currentUser, roleOn } from "@/lib/auth";
import { getT } from "@/lib/i18n/server";

// A CSV to fill in and import: headings in the user's language, a few example rows.
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const u = await currentUser();
  const { id } = await ctx.params;
  if (!u || !(await roleOn(u, Number(id)))) return new Response("Forbidden", { status: 403 });
  const { lang } = await getT();
  const pt = lang === "pt";
  const sep = pt ? ";" : ",";
  const rows = pt
    ? [["Tarefa", "Início", "Fim", "% Concluído", "Marco", "Fase"],
       ["Fundações", "", "", "", "", ""],
       ["Escavação", "01/03/2027", "12/03/2027", "100", "", "Fundações"],
       ["Betão das sapatas", "15/03/2027", "26/03/2027", "40", "", "Fundações"],
       ["Fundações concluídas", "26/03/2027", "26/03/2027", "", "sim", "Fundações"]]
    : [["Task", "Start", "Finish", "% Complete", "Milestone", "Phase"],
       ["Foundations", "", "", "", "", ""],
       ["Excavation", "2027-03-01", "2027-03-12", "100", "", "Foundations"],
       ["Footing concrete", "2027-03-15", "2027-03-26", "40", "", "Foundations"],
       ["Foundations complete", "2027-03-26", "2027-03-26", "", "yes", "Foundations"]];
  const csv = "﻿" + rows.map((r) => r.join(sep)).join("\r\n") + "\r\n";
  return new Response(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${pt ? "modelo-programa" : "programme-template"}.csv"` },
  });
}

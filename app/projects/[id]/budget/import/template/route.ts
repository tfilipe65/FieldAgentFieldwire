import { currentUser, roleOn } from "@/lib/auth";
import { getT } from "@/lib/i18n/server";

// A CSV to fill in and import: headings in the user's language, a few example lines.
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const u = await currentUser();
  const { id } = await ctx.params;
  if (!u || !(await roleOn(u, Number(id)))) return new Response("Forbidden", { status: 403 });
  const { lang } = await getT();
  const pt = lang === "pt";
  const rows = pt
    ? [["Código", "Descrição", "Valor"], ["01-100", "Estaleiro e condições gerais", "38000,00"], ["03-300", "Betão e estrutura", "165000,00"], ["09-300", "Revestimentos e pavimentos", "42000,00"]]
    : [["Code", "Description", "Amount"], ["01-100", "General conditions & site setup", "38000.00"], ["03-300", "Concrete & structure", "165000.00"], ["09-300", "Tiling & flooring", "42000.00"]];
  const csv = "﻿" + rows.map((r) => r.join(pt ? ";" : ",")).join("\r\n") + "\r\n";
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${pt ? "modelo-orcamento" : "budget-template"}.csv"` } });
}

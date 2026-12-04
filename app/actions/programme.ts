"use server";
// Step 1 of the programme import: read the uploaded Excel, CSV or MS Project XML file and show what it holds (nothing is saved yet).
// Step 2, creating the schedule, is importSchedule in app/actions/schedule.ts.
import { projectAction } from "@/lib/auth";
import { id } from "@/lib/form";
import { getT } from "@/lib/i18n/server";
import { parseProgramme, ProgrammeError, type ProgRow } from "@/lib/programme";

export type ReadState = { error?: string; filename?: string; rows?: ProgRow[]; warnings?: string[]; project?: number } | undefined;

/** Step 1: read the uploaded file and send back what it holds (nothing is saved yet). */
export async function readProgramme(_prev: ReadState, fd: FormData): Promise<ReadState> {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "edit");
  const { t } = await getT();
  const f = fd.get("file");
  if (typeof f !== "object" || f === null || !("arrayBuffer" in f) || f.size === 0) return { error: t("Choose a file first") };
  const name = (f as File).name;
  try {
    const parsed = parseProgramme(name, Buffer.from(await (f as File).arrayBuffer()));
    return {
      filename: name, project: pid, rows: parsed.rows,
      warnings: parsed.warnings.map((w) => { const m = /^(\d+) dates could not be read/.exec(w); return m ? t("{n} dates could not be read and were left empty", { n: m[1] }) : w; }),
    };
  } catch (e) {
    const code = e instanceof ProgrammeError ? e.message : "unreadable";
    const msg: Record<string, string> = {
      type: t("This file type is not supported. Save the programme as Excel (.xlsx) or CSV, or in MS Project use File > Save As > XML."),
      size: t("The file is too big (12 MB at most)."),
      empty: t("No tasks were found in the file."),
      "no-columns": t("Could not find the columns. The first rows need headings such as Task, Start and Finish (or Tarefa, Início and Fim)."),
      unreadable: t("The file could not be read. Is it a real Excel, CSV or MS Project XML file?"),
    };
    return { error: msg[code] ?? msg.unreadable };
  }
}

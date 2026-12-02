import "server-only";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { q, q1 } from "./db";
import { filesDir } from "./data-dir";
import { iso } from "./fmt";

export type FieldDef = { id: string; label: string; type: "text" | "longtext" | "number" | "date" | "checkbox" | "dropdown" | "yesno" | "section"; options?: string[] };

export const FIELD_TYPES: { key: FieldDef["type"]; label: string }[] = [
  { key: "text", label: "Text" }, { key: "longtext", label: "Long text" }, { key: "number", label: "Number" },
  { key: "date", label: "Date" }, { key: "checkbox", label: "Checkbox" }, { key: "dropdown", label: "Dropdown" },
  { key: "yesno", label: "Pass / Fail / N/A" }, { key: "section", label: "Section heading" },
];

const f = (id: string, label: string, type: FieldDef["type"], options?: string[]): FieldDef => ({ id, label, type, ...(options ? { options } : {}) });

// Fieldwire's stock form types, as editable templates.
export const DEFAULT_TEMPLATES: { name: string; fields: FieldDef[] }[] = [
  { name: "Daily Report", fields: [
    f("date", "Date", "date"), f("weather", "Weather", "dropdown", ["Sunny", "Cloudy", "Rain", "Wind", "Storm"]), f("temp", "Temperature (°C)", "text"),
    f("crew", "Workers on site", "number"), f("work", "Work performed today", "longtext"), f("delays", "Delays / issues", "longtext"),
    f("visitors", "Visitors", "text"), f("incident", "Safety incident today?", "yesno"), f("notes", "Notes", "longtext")] },
  { name: "Inspection Request", fields: [
    f("type", "Inspection type", "dropdown", ["Foundations", "Reinforcement", "Electrical first fix", "Plumbing first fix", "Waterproofing", "Final"]),
    f("requested", "Requested date", "date"), f("area", "Area / location", "text"), f("contractor", "Contractor", "text"),
    f("result", "Result", "dropdown", ["Pass", "Fail", "Partial", "Re-inspect"]), f("comments", "Comments", "longtext")] },
  { name: "RFI", fields: [
    f("subject", "Subject", "text"), f("question", "Question", "longtext"), f("needed", "Response needed by", "date"), f("ref", "Drawing / spec reference", "text"),
    f("response", "Response", "longtext"), f("cost", "Cost impact?", "yesno"), f("schedule", "Schedule impact?", "yesno")] },
  { name: "Safety Audit", fields: [
    f("s1", "Site checks", "section"), f("ppe", "PPE worn by everyone", "yesno"), f("housekeeping", "Housekeeping / access routes clear", "yesno"),
    f("scaffold", "Scaffolding tagged and stable", "yesno"), f("excav", "Excavations protected", "yesno"), f("aid", "First-aid kit stocked", "yesno"),
    f("fire", "Fire extinguishers in place", "yesno"), f("comments", "Comments / actions", "longtext")] },
  { name: "Timesheet", fields: [
    f("worker", "Worker", "text"), f("date", "Date", "date"), f("hours", "Hours worked", "number"), f("task", "Task", "text"), f("notes", "Notes", "longtext")] },
  { name: "Time & Materials", fields: [
    f("desc", "Description of extra work", "longtext"), f("labour", "Labour hours", "number"), f("materials", "Materials used", "longtext"),
    f("equip", "Equipment", "longtext"), f("approved", "Approved by", "text")] },
];

const DEFAULT_CATEGORIES: [string, string][] = [
  ["Architectural", "#2f80ed"], ["Structural", "#6b7a90"], ["Electrical", "#f5a524"], ["Plumbing", "#0f9fb0"], ["Mechanical", "#8e4ec6"],
  ["Finishes", "#d6409f"], ["Safety", "#e5484d"], ["Punch list", "#2ba24c"], ["Other", "#9aa5b1"],
];

/** The stock content every new project starts with: categories, tags, form templates. */
export async function setupProject(projectId: number) {
  for (const [name, color] of DEFAULT_CATEGORIES) await q("INSERT INTO categories (project_id, name, color) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [projectId, name, color]);
  for (const t of DEFAULT_TEMPLATES) await q("INSERT INTO form_templates (project_id, name, fields) VALUES ($1,$2,$3)", [projectId, t.name, JSON.stringify(t.fields)]);
  await q("INSERT INTO plan_folders (project_id, name, sort) VALUES ($1,'Architectural',1),($1,'Structural',2),($1,'MEP',3)", [projectId]);
}

// ---------- sample project ----------

const ROOMS_GROUND: [string, number, number, number, number][] = [
  ["Living room", 40, 40, 560, 420], ["Kitchen", 600, 40, 380, 240], ["Dining", 600, 280, 380, 180], ["Bedroom 1", 980, 40, 380, 280], ["Bath 1", 980, 320, 190, 140],
  ["Hall", 1170, 320, 190, 140], ["Garage", 40, 460, 560, 280], ["Utility", 600, 460, 380, 140], ["Store", 980, 460, 380, 140], ["Terrace", 600, 600, 760, 140],
];
const ROOMS_FIRST: [string, number, number, number, number][] = [
  ["Master bedroom", 40, 40, 480, 330], ["Ensuite", 520, 40, 240, 330], ["Dressing", 760, 40, 240, 200], ["Landing", 760, 240, 240, 130],
  ["Bedroom 2", 1000, 40, 360, 330], ["Bedroom 3", 40, 370, 480, 330], ["Bath 2", 520, 370, 240, 330], ["Study", 760, 370, 240, 330], ["Balcony", 1000, 370, 360, 330],
];

function planSvg(title: string, rooms: typeof ROOMS_GROUND) {
  const shapes = rooms.map(([n, x, y, w, h]) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff" stroke="#1d2a3a" stroke-width="6"/>` +
    `<text x="${x + w / 2}" y="${y + h / 2}" font-family="Arial" font-size="26" text-anchor="middle" fill="#4a5a6c">${n}</text>`).join("");
  const doors = rooms.filter((_, i) => i % 2 === 0).map(([, x, y, , h]) => `<path d="M${x + 30} ${y + h} a50 50 0 0 1 50 -50" fill="none" stroke="#8a97a6" stroke-width="3"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1400 800" width="1400" height="800"><rect width="1400" height="800" fill="#f4f7fa"/>` +
    `<g>${shapes}${doors}</g><text x="40" y="780" font-family="Arial" font-size="28" fill="#1d2a3a" font-weight="bold">${title}</text>` +
    `<text x="1360" y="780" font-family="Arial" font-size="20" fill="#6b7a90" text-anchor="end">Scale 1:100 (sample drawing)</text></svg>`;
}

async function storeFile(projectId: number, kind: "plan", name: string, svg: string, uid: number) {
  fs.mkdirSync(filesDir(), { recursive: true });
  const stored = crypto.randomUUID() + ".svg";
  fs.writeFileSync(path.join(filesDir(), stored), svg);
  const r = await q1<{ id: number }>(
    `INSERT INTO files (project_id, kind, name, original_name, stored_name, mime, bytes, uploaded_by)
     VALUES ($1,$2,$3,$4,$5,'image/svg+xml',$6,$7) RETURNING id`,
    [projectId, kind, name, name + ".svg", stored, svg.length, uid]);
  return r!.id;
}

export const SAMPLE_NAME = "Villa Oliveira – Lagos";

export async function createSampleProject(uid: number): Promise<number> {
  const p = (await q1<{ id: number }>(
    "INSERT INTO projects (name, code, address, description) VALUES ($1,'2026-014','Rua das Flores 12, Lagos','Sample project: 2-storey villa, showing every tool.') RETURNING id", [SAMPLE_NAME]))!.id;
  await setupProject(p);
  await q("INSERT INTO project_members (project_id, user_id, role) VALUES ($1,$2,'admin') ON CONFLICT DO NOTHING", [p, uid]);

  // two sample colleagues so assignments and the Team page have people in them
  const hash = await bcrypt.hash("sample1234", 10);
  const crew: number[] = [];
  for (const [username, name, role] of [["maria", "Maria Santos", "member"], ["joao", "João Silva", "member"], ["client", "Client Viewer", "follower"]]) {
    const u = (await q1<{ id: number }>(
      "INSERT INTO users (username, name, password_hash) VALUES ($1,$2,$3) ON CONFLICT (username) DO UPDATE SET name = users.name RETURNING id", [username, name, hash]))!.id;
    await q("INSERT INTO project_members (project_id, user_id, role) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [p, u, role]);
    crew.push(u);
  }
  const [maria, joao] = crew;

  // locations
  const loc = async (name: string, parent: number | null, sort = 0) =>
    (await q1<{ id: number }>("INSERT INTO locations (project_id, parent_id, name, sort) VALUES ($1,$2,$3,$4) RETURNING id", [p, parent, name, sort]))!.id;
  const house = await loc("Main house", null);
  const gf = await loc("Ground floor", house, 1);
  const ff = await loc("First floor", house, 2);
  const roof = await loc("Roof", house, 3);
  const ext = await loc("External works", null, 1);
  const lGarage = await loc("Garage", gf), lKitchen = await loc("Kitchen", gf), lLiving = await loc("Living room", gf);
  const lMaster = await loc("Master bedroom", ff), lBath2 = await loc("Bath 2", ff);
  const lPool = await loc("Pool area", ext);

  // plans
  const arch = (await q1<{ id: number }>("SELECT id FROM plan_folders WHERE project_id = $1 AND name = 'Architectural'", [p]))!.id;
  const sheets: Record<string, number> = {};
  for (const [num, title, svg] of [
    ["A-101", "Ground floor plan", planSvg("A-101  Ground floor plan", ROOMS_GROUND)],
    ["A-102", "First floor plan", planSvg("A-102  First floor plan", ROOMS_FIRST)],
  ] as const) {
    const sid = (await q1<{ id: number }>("INSERT INTO plan_sheets (project_id, folder_id, number, title) VALUES ($1,$2,$3,$4) RETURNING id", [p, arch, num, title]))!.id;
    const fid = await storeFile(p, "plan", `${num} ${title}`, svg, uid);
    await q("INSERT INTO plan_versions (sheet_id, version_no, file_id, note, uploaded_by) VALUES ($1,1,$2,'Issued for construction',$3)", [sid, fid, uid]);
    sheets[num] = sid;
  }

  const cat = async (name: string) => (await q1<{ id: number }>("SELECT id FROM categories WHERE project_id = $1 AND name = $2", [p, name]))!.id;
  const tag = async (name: string) => (await q1<{ id: number }>("INSERT INTO tags (project_id, name) VALUES ($1,$2) ON CONFLICT (project_id, name) DO UPDATE SET name = excluded.name RETURNING id", [p, name]))!.id;
  const d = (n: number) => { const x = new Date(); x.setDate(x.getDate() + n); return iso(x); };

  const mk = async (title: string, status: string, category: string, sheet: string | null, x: number | null, y: number | null,
    assignee: number | null, location: number | null, start: number | null, end: number | null, desc: string, tagNames: string[] = [], checks: string[] = []) => {
    const num = (await q1<{ n: number }>("SELECT COALESCE(MAX(number),0)+1 AS n FROM tasks WHERE project_id = $1", [p]))!.n;
    const t = (await q1<{ id: number }>(
      `INSERT INTO tasks (project_id, number, title, description, status, category_id, assignee_id, location_id, sheet_id, pin_x, pin_y, start_date, end_date, created_by, completed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
      [p, num, title, desc, status, await cat(category), assignee, location, sheet ? sheets[sheet] : null, x, y,
       start === null ? null : d(start), end === null ? null : d(end), uid, status === "completed" || status === "verified" ? new Date().toISOString() : null]))!.id;
    for (const g of tagNames) await q("INSERT INTO task_tags (task_id, tag_id) VALUES ($1,$2)", [t, await tag(g)]);
    let i = 0;
    for (const c of checks) await q("INSERT INTO task_checks (task_id, text, done, sort) VALUES ($1,$2,$3,$4)", [t, c, status === "completed" || status === "verified" || i === 0, i++]);
    return t;
  };

  const t1 = await mk("Crack in kitchen lintel", "p1", "Structural", "A-101", 0.52, 0.2, joao, lKitchen, -2, 3, "Hairline crack above the kitchen window, to be inspected by the engineer before plastering.", ["urgent"], ["Photograph crack", "Engineer visit", "Repair detail agreed"]);
  await mk("Socket positions in living room", "p2", "Electrical", "A-101", 0.25, 0.35, maria, lLiving, 0, 5, "Move the two wall sockets 300 mm to the left, as agreed with the client.", ["client request"]);
  await mk("Garage door opening wrong size", "p1", "Architectural", "A-101", 0.2, 0.7, joao, lGarage, -5, -1, "Opening is 80 mm narrower than the door supplied. Check the drawing and agree a fix.", ["urgent", "rework"]);
  await mk("Seal terrace drainage outlet", "p3", "Plumbing", "A-101", 0.7, 0.82, maria, lPool, 2, 9, "Outlet needs sealing before the screed is laid.");
  await mk("Screed level check", "p2", "Finishes", "A-101", 0.8, 0.55, joao, lGarage, 1, 4, "Check screed level in the utility with a laser; max 3 mm over 2 m.", [], ["Set up laser", "Record readings"]);
  await mk("Fire alarm cable route", "completed", "Electrical", "A-101", 0.45, 0.75, maria, lKitchen, -12, -6, "Route agreed and installed behind the ceiling void.", ["done on site"], ["Route", "Install", "Test"]);
  await mk("Door frame plumb check", "verified", "Architectural", "A-101", 0.1, 0.2, joao, lLiving, -20, -14, "All internal door frames checked and verified plumb.");
  await mk("Master bedroom window sill height", "p2", "Architectural", "A-102", 0.2, 0.25, maria, lMaster, 0, 6, "Sill is 50 mm too high against the elevation. Confirm acceptable with the architect.", ["client request"]);
  await mk("Ensuite waterproofing", "p1", "Plumbing", "A-102", 0.46, 0.3, joao, lBath2, -1, 2, "Waterproof membrane needs a second coat on the shower floor and up the walls 200 mm.", ["urgent"], ["Second coat", "Flood test 24 h"]);
  await mk("Bathroom tile samples", "p3", "Finishes", "A-102", 0.52, 0.72, maria, lBath2, 3, 10, "Client to approve the tile samples on site.", ["client request"]);
  await mk("Roof tiles delivery", "p2", "Other", null, null, null, joao, roof, 4, 8, "Delivery booked for next week. Need a space for the pallets.");
  await mk("Site hoarding repair", "completed", "Safety", null, null, null, maria, ext, -8, -7, "Two broken hoarding panels replaced.");
  await mk("Pool excavation survey", "p3", "Structural", null, null, null, null, lPool, 6, 12, "Survey to confirm the excavation depth before the pool contractor mobilises.");

  await q("INSERT INTO task_relations (task_id, related_id) SELECT $1, id FROM tasks WHERE project_id = $2 AND title = 'Socket positions in living room'", [t1, p]);
  await q("INSERT INTO messages (project_id, task_id, user_id, body) VALUES ($1,$2,$3,'Engineer can come Thursday morning. Please leave the scaffold in place.')", [p, t1, maria]);
  await q("INSERT INTO messages (project_id, task_id, user_id, body) VALUES ($1,$2,$3,'Photos uploaded. Crack looks about 0.3 mm wide, no movement since last week.')", [p, t1, joao]);
  await q("INSERT INTO messages (project_id, task_id, user_id, body) VALUES ($1,NULL,$2,'Welcome to the project. Use the Plans tab to drop pins for anything that needs doing.')", [p, uid]);

  // a filled daily report
  const tpl = (await q1<{ id: number; name: string; fields: unknown }>("SELECT id, name, fields FROM form_templates WHERE project_id = $1 AND name = 'Daily Report'", [p]))!;
  await q(`INSERT INTO forms (project_id, template_id, number, title, template_name, fields, data, status, created_by)
           VALUES ($1,$2,1,$3,$4,$5,$6,'submitted',$7)`,
    [p, tpl.id, "Daily Report " + d(-1), tpl.name, JSON.stringify(tpl.fields),
     JSON.stringify({ date: d(-1), weather: "Sunny", temp: "24", crew: 11, work: "Block work first floor, electrical first fix ground floor, screed prep in garage.", delays: "Concrete pump arrived 1 h late.", visitors: "Engineer (cracks)", incident: "No", notes: "" }), uid]);
  await q("INSERT INTO activity (project_id, entity, entity_id, user_id, action, detail) VALUES ($1,'project',$1,$2,'created','Sample project loaded')", [p, uid]);
  return p;
}

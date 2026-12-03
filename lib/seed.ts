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
  await seedControls(p, uid, maria, joao, d);
  await q("INSERT INTO activity (project_id, entity, entity_id, user_id, action, detail) VALUES ($1,'project',$1,$2,'created','Sample project loaded')", [p, uid]);
  return p;
}

/** RFIs, submittals, changes, meetings, milestones, safety and weather for the sample project. */
async function seedControls(p: number, uid: number, maria: number, joao: number, d: (n: number) => string) {
  const trade = async (name: string, company: string, contact: string, phone: string, insurance: number, licence: string) =>
    (await q1<{ id: number }>("INSERT INTO trades (project_id, name, company, contact, phone, email, licence_no, insurance_expiry) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
      [p, name, company, contact, phone, contact.split(" ")[0].toLowerCase() + "@example.com", licence, d(insurance)]))!.id;
  const tConc = await trade("Concrete & structure", "Betões do Sul Lda", "Rui Costa", "+351 912 000 111", 120, "ALV-20418");
  const tElec = await trade("Electrical", "Luz Algarve Lda", "Ana Pires", "+351 913 000 222", 20, "ALV-31877");
  const tPlum = await trade("Plumbing", "Águas & Tubos", "Nuno Reis", "+351 914 000 333", -15, "ALV-27350");
  const tTile = await trade("Tiling & flooring", "Ladrilhos Lagos", "Paulo Neves", "+351 915 000 444", 200, "ALV-18092");
  await q("INSERT INTO trades (project_id, name) VALUES ($1,'Roofing & waterproofing'),($1,'Pool')", [p]);

  const note = (type: string, id: number, user: number | null, kind: string, body: string) =>
    q("INSERT INTO record_notes (project_id, record_type, record_id, user_id, kind, body) VALUES ($1,$2,$3,$4,$5,$6)", [p, type, id, user, kind, body]);

  // RFIs
  const rfi = async (n: number, subject: string, question: string, status: string, ball: number | null, trade: number | null, due: number | null, spec: string | null, drawing: string | null) =>
    (await q1<{ id: number }>(
      "INSERT INTO rfis (project_id, number, subject, question, status, ball_in_court, trade_id, due_date, spec_section, drawing_ref, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id",
      [p, n, subject, question, status, ball, trade, due === null ? null : d(due), spec, drawing, uid]))!.id;
  const r1 = await rfi(1, "Lintel depth over kitchen window", "Drawing S-201 shows a 150 mm lintel but the opening is 2.4 m. Please confirm the lintel size and the bearing length.", "open", joao, tConc, -2, "03 30 00", "S-201");
  const r2 = await rfi(2, "Floor drain position in Bath 2", "Floor drain clashes with the joist. Can the drain move 200 mm towards the wall?", "closed", maria, tPlum, -10, "22 13 00", "A-102");
  await rfi(3, "Garage door finish colour", "Client asked for anthracite grey. Confirm the RAL reference with the architect.", "draft", null, null, 5, null, null);
  await note("rfi", r1, maria, "comment", "Engineer has been asked, answer expected Thursday.");
  await note("rfi", r2, joao, "official", "Yes, move the drain 200 mm towards the wall. Notch the joist no more than 30 mm and add a trimmer.");
  await q("UPDATE rfis SET answered_at = now() - interval '3 days', closed_at = now() - interval '2 days' WHERE id = $1", [r2]);

  // submittals
  const sub = async (n: number, title: string, spec: string, kind: string, status: string, rev: number, ball: number | null, trade: number | null, due: number | null, onSite: number | null, lead: number | null) =>
    (await q1<{ id: number }>(
      "INSERT INTO submittals (project_id, number, title, spec_section, kind, status, revision, ball_in_court, trade_id, due_date, required_on_site, lead_time_days, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id",
      [p, n, title, spec, kind, status, rev, ball, trade, due === null ? null : d(due), onSite === null ? null : d(onSite), lead, uid]))!.id;
  const s1 = await sub(1, "Porcelain floor tiles, ground floor", "09 30 00", "sample", "in_review", 0, uid, tTile, 3, 40, 21);
  const s2 = await sub(2, "Consumer unit and cable schedule", "26 24 00", "product_data", "revise", 1, maria, tElec, -4, 25, 14);
  await sub(3, "Rebar shop drawings, first floor slab", "03 20 00", "shop_drawing", "approved", 0, null, tConc, -20, -10, null);
  await note("submittal", s1, maria, "event", "Status → In review");
  await note("submittal", s1, uid, "comment", "Client prefers the matt finish. Waiting on the sample board.");
  await note("submittal", s2, uid, "event", "Status → Revise and resubmit");
  await note("submittal", s2, uid, "comment", "Circuit 4 is shown as 16 A but the oven needs 32 A. Please revise and resubmit.");

  // changes
  const change = async (n: number, title: string, desc: string, reason: string, scope: string, status: string, trade: number | null, rom: number | null, days: number | null, rfiId: number | null, co: number | null) =>
    (await q1<{ id: number }>(
      "INSERT INTO changes (project_id, number, title, description, reason, scope, status, trade_id, rom, schedule_days, rfi_id, co_number, due_date, decided_at, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id",
      [p, n, title, desc, reason, scope, status, trade, rom, days, rfiId, co, status === "pending" ? d(7) : null, status === "approved" ? new Date().toISOString() : null, uid]))!.id;
  const c1 = await change(1, "Quartz worktop instead of laminate", "Client request at the kitchen walk-through.", "owner_request", "out_of_scope", "approved", tTile, null, 3, null, 1);
  const c2 = await change(2, "Extra trimmer at Bath 2 floor drain", "Follows the answer to RFI 2.", "design_change", "in_scope", "pending", tConc, 650, 0, r2, null);
  await change(3, "Additional sockets in the study", "Six more double sockets, client request.", "owner_request", "out_of_scope", "draft", tElec, 1200, null, null, null);
  await q("INSERT INTO change_lines (change_id, description, qty, unit, unit_cost) VALUES ($1,'Quartz worktop, supply and fit',6.4,'m²',420),($1,'Cut-outs for hob and sink',1,'item',180),($1,'Credit: laminate worktop',6.4,'m²',-95)", [c1]);
  await q("INSERT INTO change_lines (change_id, description, qty, unit, unit_cost) VALUES ($1,'Steel trimmer and fixings',1,'item',240),($1,'Labour',8,'h',38),($1,'Make good',1,'item',106)", [c2]);
  await note("change", c2, uid, "event", "Status → Pending approval");

  // milestones, linked to tasks so the Gantt shows them
  const ms = async (name: string, due: number, color: string, done: boolean, titles: string[]) => {
    const m = (await q1<{ id: number }>("INSERT INTO milestones (project_id, name, due_date, completed_on, color) VALUES ($1,$2,$3,$4,$5) RETURNING id", [p, name, d(due), done ? d(due) : null, color]))!.id;
    await q("INSERT INTO milestone_tasks (milestone_id, task_id) SELECT $1, id FROM tasks WHERE project_id = $2 AND title = ANY($3)", [m, p, titles]);
  };
  await ms("Foundations and slab complete", -18, "#2ba24c", true, ["Door frame plumb check"]);
  await ms("First fix complete", 6, "#2f80ed", false, ["Fire alarm cable route", "Socket positions in living room", "Ensuite waterproofing"]);
  await ms("Roof watertight", 9, "#e8801f", false, ["Roof tiles delivery"]);
  await ms("Handover", 28, "#8e4ec6", false, ["Bathroom tile samples", "Screed level check"]);

  // meetings
  const mt = async (n: number, title: string, when: number, status: string, notes: string | null) =>
    (await q1<{ id: number }>("INSERT INTO meetings (project_id, number, title, series, meeting_date, start_time, end_time, location, status, notes, created_by) VALUES ($1,$2,$3,'Weekly site meeting',$4,'09:00','10:00','Site office',$5,$6,$7) RETURNING id",
      [p, n, title, d(when), status, notes, uid]))!.id;
  const m1 = await mt(1, "Site meeting 1", -7, "held", "Programme on track. Engineer to inspect the kitchen lintel crack.");
  const m2 = await mt(2, "Site meeting 2", 0, "scheduled", null);
  await q("INSERT INTO meeting_attendees (meeting_id, user_id, name, present) VALUES ($1,$2,'Tony',true),($1,$3,'Maria Santos',true),($1,$4,'João Silva',true)", [m1, uid, maria, joao]);
  await q("INSERT INTO meeting_attendees (meeting_id, user_id, name, present) VALUES ($1,$2,'Tony',false),($1,$3,'Maria Santos',false),($1,$4,'João Silva',false)", [m2, uid, maria, joao]);
  await q("INSERT INTO meeting_attendees (meeting_id, name, company, present) VALUES ($1,'Rui Costa','Betões do Sul Lda',true)", [m1]);
  await q("INSERT INTO meeting_items (meeting_id, kind, topic, notes) VALUES ($1,'agenda','Safety and site access','No incidents. Hoarding repaired.'),($1,'agenda','Programme','First fix starts Monday on the ground floor.'),($1,'agenda','Open RFIs','Lintel depth still waiting on the engineer.')", [m1]);
  await q("INSERT INTO meeting_items (meeting_id, kind, topic, assignee_id, due_date, done) VALUES ($1,'action','Confirm engineer visit for the kitchen lintel',$2,$3,false),($1,'action','Order roof tiles',$4,$5,true)", [m1, maria, d(2), joao, d(-3)]);
  await q("INSERT INTO meeting_items (meeting_id, kind, topic) VALUES ($1,'agenda','Safety and site access'),($1,'agenda','Programme')", [m2]);

  // safety ledger
  type Extra = { injury?: boolean; lost?: number; attendees?: number; trade?: number | null; action?: string };
  const saf = async (n: number, when: number, kind: string, sev: string | null, title: string, desc: string | null, status: string, x: Extra = {}) =>
    q("INSERT INTO safety_entries (project_id, number, entry_date, kind, severity, title, description, status, injury, lost_days, attendees, trade_id, corrective_action, reported_by, closed_on) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)",
      [p, n, d(when), kind, sev, title, desc, status, x.injury ?? false, x.lost ?? 0, x.attendees ?? null, x.trade ?? null, x.action ?? null, uid, status === "closed" ? d(when) : null]);
  await saf(1, -30, "toolbox_talk", null, "Working at height", "Scaffold checks, harness use and edge protection.", "closed", { attendees: 12 });
  await saf(2, -21, "first_aid", "low", "Splinter in hand, carpenter", "Cleaned and dressed on site. No time lost.", "closed", { injury: true, trade: tConc, action: "Gloves required for handling timber." });
  await saf(3, -9, "near_miss", "medium", "Unsecured scaffold board fell from the first lift", "Nobody below at the time.", "closed", { action: "Boards tied, toe boards added, re-inspected." });
  await saf(4, -4, "inspection", null, "Weekly scaffold inspection", "Tagged green.", "closed");
  await saf(5, -2, "hazard", "high", "Open trench by the pool area without barrier", "Barrier tape only.", "open", { trade: tConc, action: "Fit hard barriers and signage by tomorrow." });
  await saf(6, -1, "toolbox_talk", null, "Manual handling and heat", "Water breaks, shade, lifting limits.", "closed", { attendees: 11 });

  // weather ledger: the last 13 days
  const wx: [number, string, number, number, number, number, string, number, string | null][] = [
    [-13, "sunny", 24, 14, 12, 0, "none", 0, null], [-12, "sunny", 25, 15, 10, 0, "none", 0, null], [-11, "partly", 22, 14, 15, 0, "none", 0, null],
    [-10, "cloudy", 20, 13, 18, 0.4, "none", 0, null], [-9, "rain", 17, 12, 28, 14.5, "stopped", 8, "Site closed. Concrete pour moved."],
    [-8, "drizzle", 18, 12, 20, 3.2, "delayed", 3, "Started late, roof works postponed."], [-7, "partly", 21, 12, 14, 0, "none", 0, null],
    [-6, "sunny", 23, 13, 9, 0, "none", 0, null], [-5, "windy", 21, 14, 48, 0, "delayed", 2, "Crane stopped above 45 km/h."], [-4, "sunny", 24, 14, 11, 0, "none", 0, null],
    [-3, "sunny", 26, 15, 8, 0, "none", 0, null], [-2, "hot", 34, 20, 7, 0, "delayed", 2, "Outdoor work stopped 14:00 to 16:00."], [-1, "sunny", 28, 17, 10, 0, "none", 0, null],
  ];
  for (const [when, cond, hi, lo, wind, rain, impact, hours, notes] of wx)
    await q("INSERT INTO weather_log (project_id, log_date, conditions, temp_high, temp_low, wind_kph, rain_mm, work_impact, hours_lost, notes, recorded_by, source) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'MSN Weather')",
      [p, d(when), cond, hi, lo, wind, rain, impact, hours, notes, uid]);
}

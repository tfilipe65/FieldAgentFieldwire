#!/usr/bin/env node
// Proves a copy of the database arrived whole: prints, for every table, the number of rows and a hash of all its
// content. Run it on the original and on the copy: the two printouts must be identical.
//
//   node scripts/db-fingerprint.mjs <data folder>        (the folder that contains db/; the app must be STOPPED)
//
// The last line is one overall hash of the whole listing, easy to compare by eye.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { PGlite } from "@electric-sql/pglite";

const data = process.argv[2];
if (!data) { console.error("Usage: node scripts/db-fingerprint.mjs <data folder>"); process.exit(1); }
const dir = path.join(path.resolve(data), "db");
if (!fs.existsSync(dir)) { console.error(`No database at ${dir}`); process.exit(1); }

const db = new PGlite(dir);
const tables = (await db.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename")).rows.map((r) => r.tablename);
const lines = [];
for (const t of tables) {
  const r = (await db.query(`SELECT count(*)::int AS n, coalesce(md5(string_agg(x::text, ',' ORDER BY x::text)), '-') AS h FROM "${t}" x`)).rows[0];
  lines.push(`${t.padEnd(28)} ${String(r.n).padStart(7)}  ${r.h}`);
}
await db.close();
console.log(`${"table".padEnd(28)} ${"rows".padStart(7)}  content hash (md5)`);
console.log(lines.join("\n"));
const total = crypto.createHash("sha256").update(lines.join("\n")).digest("hex").slice(0, 16);
console.log(`\n${tables.length} tables, ${lines.reduce((a, l) => a + Number(l.slice(29, 36)), 0)} rows. Overall fingerprint: ${total}`);

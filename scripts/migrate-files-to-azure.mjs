#!/usr/bin/env node
// Copies the uploaded files from the local files/ folder into the private Azure Blob container, under the same names
// (the UUID names the database already refers to), and checks every one against the local copy.
//
//   node scripts/migrate-files-to-azure.mjs --dry-run            only list what it would do
//   node scripts/migrate-files-to-azure.mjs                      upload + verify
//
// Options:
//   --data-dir <folder>    the data folder holding files/ and db/   (default: $SITEAGENT_DATA_DIR)
//   --env-file <file>      read AZURE_STORAGE_CONNECTION_STRING / AZURE_STORAGE_CONTAINER from this file (Node 20.12+)
//   --no-db                do not open the database (then it cannot say which files are unused)
//   --referenced-only      leave out files no database row points to (by default every file is copied: nothing may be lost)
//   --dry-run              change nothing
//
// Safe to run again: a file already in the container with identical content is skipped. Nothing local is ever deleted.
// Run it with the app STOPPED when it reads the database (PGlite allows one process at a time).
// Exit code 0 = every file is in Azure and verified; 1 = something failed (do NOT delete the local files).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const dry = flag("--dry-run");

const envFile = opt("--env-file");
if (envFile) process.loadEnvFile(path.resolve(envFile));
const dataDir = path.resolve(opt("--data-dir") || process.env.SITEAGENT_DATA_DIR || "");
if (!opt("--data-dir") && !process.env.SITEAGENT_DATA_DIR) { console.error("Give --data-dir <folder> (or set SITEAGENT_DATA_DIR)."); process.exit(1); }
const filesDir = path.join(dataDir, "files");
if (!fs.existsSync(filesDir)) { console.error(`No files folder at ${filesDir}`); process.exit(1); }
const conn = process.env.AZURE_STORAGE_CONNECTION_STRING;
const containerName = process.env.AZURE_STORAGE_CONTAINER || "siteagent-files";
if (!conn) { console.error("AZURE_STORAGE_CONNECTION_STRING is not set (use --env-file or the environment)."); process.exit(1); }

const MIME = { ".svg": "image/svg+xml", ".pdf": "application/pdf", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".txt": "text/plain", ".csv": "text/csv" };
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");

// what the database says about each stored name
const rows = new Map(); // stored_name -> { mime, original_name }
if (!flag("--no-db")) {
  const pg = path.join(dataDir, "db");
  if (!fs.existsSync(pg)) { console.error(`No database at ${pg} (use --no-db to skip it).`); process.exit(1); }
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite(pg);
  for (const r of (await db.query("SELECT stored_name, mime, original_name FROM files")).rows) rows.set(r.stored_name, r);
  await db.close();
}

const local = fs.readdirSync(filesDir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name).sort();
const missingLocally = [...rows.keys()].filter((n) => !local.includes(n));
const unreferenced = flag("--no-db") ? [] : local.filter((n) => !rows.has(n));
const todo = flag("--referenced-only") ? local.filter((n) => rows.has(n) || flag("--no-db")) : local;

console.log(`${dry ? "[DRY RUN] " : ""}Data folder : ${dataDir}`);
console.log(`Container   : ${containerName}`);
console.log(`Local files : ${local.length}   database rows: ${flag("--no-db") ? "(not read)" : rows.size}`);
if (missingLocally.length) console.log(`WARNING: ${missingLocally.length} database row(s) have no local file: ${missingLocally.join(", ")}`);
if (unreferenced.length) console.log(`Note: ${unreferenced.length} local file(s) are not used by any database row: ${unreferenced.join(", ")}${flag("--referenced-only") ? " (left out)" : " (copied anyway)"}`);

const { BlobServiceClient } = await import("@azure/storage-blob");
const container = BlobServiceClient.fromConnectionString(conn).getContainerClient(containerName);
let reachable = false;
try { reachable = await container.exists(); }
catch (e) { console.error(`Could not reach Azure Storage: ${e.message}`); process.exit(1); }
if (!reachable) { console.error(`The container "${containerName}" does not exist. Ask Nuno to create it (private, soft delete on).`); process.exit(1); }

const done = { uploaded: [], skipped: [], failed: [] };
for (const name of todo) {
  const buf = fs.readFileSync(path.join(filesDir, name));
  const blob = container.getBlockBlobClient(name);
  try {
    if (await blob.exists()) {
      const same = sha(await blob.downloadToBuffer()) === sha(buf);
      if (same) { done.skipped.push(name); console.log(`  skip      ${name} (already there, identical, ${buf.length} bytes)`); continue; }
      if (dry) { console.log(`  DIFFERS   ${name} (the container has a different file under this name; would stop here)`); done.failed.push(name); continue; }
      throw new Error("the container already holds a DIFFERENT file under this name; not overwriting it");
    }
    if (dry) { console.log(`  would upload ${name} (${buf.length} bytes)`); done.uploaded.push(name); continue; }
    const meta = rows.get(name);
    await blob.uploadData(buf, {
      blobHTTPHeaders: { blobContentType: meta?.mime || MIME[path.extname(name).toLowerCase()] || "application/octet-stream" },
      metadata: meta?.original_name ? { originalname: encodeURIComponent(meta.original_name).slice(0, 500) } : undefined,
    });
    const back = await blob.downloadToBuffer(); // verify: size and hash against the local copy
    if (back.length !== buf.length || sha(back) !== sha(buf)) throw new Error("check failed: the uploaded copy does not match the local file");
    done.uploaded.push(name); console.log(`  uploaded  ${name} (${buf.length} bytes, verified)`);
  } catch (e) {
    done.failed.push(name); console.log(`  FAILED    ${name}: ${e.message}`);
  }
}

console.log(`\nSummary${dry ? " (dry run, nothing changed)" : ""}: ${done.uploaded.length} ${dry ? "to upload" : "uploaded"}, ${done.skipped.length} skipped (already there), ${done.failed.length} failed.`);
if (done.failed.length) { console.log("NOT clean: keep the local files and run again after fixing the cause."); process.exit(1); }
console.log(dry ? "Dry run finished." : "Clean: every file is in Azure and matches the local copy. The local files/ folder can now be removed once you have a backup.");

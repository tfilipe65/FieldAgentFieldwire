import "server-only";
// Embedded Postgres (PGlite): the database is a folder on this PC (see data-dir.ts). No server to install.
// db/migrations/*.sql are applied in name order the first time they are seen.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import fs from "fs";
import path from "path";
import bcrypt from "bcryptjs";
import { dbDir, resourcesDir } from "./data-dir";

declare global {
  var __fafDb__: Promise<PGlite> | undefined;
}

// DATE stays "YYYY-MM-DD" (no timezone shift); NUMERIC and BIGINT become numbers; TIME becomes "HH:MM".
const PARSERS = {
  1082: (v: string) => v,
  1700: (v: string) => Number(v),
  20: (v: string) => Number(v),
  1083: (v: string) => v.slice(0, 5),
  // timestamps come back as ISO strings so they can be passed to client components and sliced like dates
  1184: (v: string) => new Date(v).toISOString(),
  1114: (v: string) => new Date(v + "Z").toISOString(),
};

async function applyMigrations(db: PGlite) {
  await db.exec("CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
  const done = new Set((await db.query<{ name: string }>("SELECT name FROM _migrations")).rows.map((r) => r.name));
  const dir = path.join(resourcesDir(), "db", "migrations");
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(f)) continue;
    await db.exec(`BEGIN;\n${fs.readFileSync(path.join(dir, f), "utf8")}\nINSERT INTO _migrations (name) VALUES ('${f}');\nCOMMIT;`);
  }
  // first run: the account owner. Change the password from the Team page.
  const n = await db.query<{ c: number }>("SELECT count(*)::int AS c FROM users");
  if (n.rows[0].c === 0) {
    await db.query("INSERT INTO users (username, name, password_hash, role) VALUES ('tony', 'Tony', $1, 'ADMIN')", [await bcrypt.hash("1265", 10)]);
  }
}

export async function openDatabase(): Promise<PGlite> {
  if (!global.__fafDb__) {
    global.__fafDb__ = (async () => {
      const { PGlite } = await import("@electric-sql/pglite");
      fs.mkdirSync(dbDir(), { recursive: true });
      const db = new PGlite(dbDir(), { parsers: PARSERS });
      await db.waitReady;
      await applyMigrations(db);
      return db;
    })();
    global.__fafDb__.catch(() => { global.__fafDb__ = undefined; });
  }
  return global.__fafDb__;
}

export async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const db = await openDatabase();
  return (await db.query<T>(sql, params)).rows;
}
export async function q1<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
  return (await q<T>(sql, params))[0] ?? null;
}

export type Tx = { query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> };
export async function tx<T>(fn: (c: Tx) => Promise<T>): Promise<T> {
  const db = await openDatabase();
  return db.transaction(async (t: Transaction) =>
    fn({ query: async <R,>(sql: string, params: unknown[] = []) => ({ rows: (await t.query<R>(sql, params)).rows }) }));
}

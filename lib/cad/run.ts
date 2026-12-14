import "server-only";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { convertCadHere } from "./convert";

/**
 * Turns a DWG, DXF or DWFX file into a PDF in a process of its own, so a big drawing (a minute of work, over a gigabyte)
 * doesn't stop the app for everybody else. The worker is cad-worker.cjs, built next to the app by the deploy
 * (scripts/build-cad-worker.mjs); where it hasn't been built (development, the desktop installer) the work is done in this process.
 */
const worker = () => path.join(process.cwd(), "cad-worker.cjs");

export async function convertCad(bytes: Buffer, fileName: string): Promise<{ pdf: Uint8Array; pages: number }> {
  if (!existsSync(worker())) return convertCadHere(bytes, fileName);
  const dir = await mkdtemp(path.join(tmpdir(), "siteagent-cad-"));
  try {
    const input = path.join(dir, "input");
    const output = path.join(dir, "output.pdf");
    await writeFile(input, bytes);
    const pages = await new Promise<number>((ok, fail) =>
      execFile(process.execPath, ["--max-old-space-size=4096", worker(), input, fileName, output], { timeout: 600_000, maxBuffer: 1024 * 1024 }, (e, stdout, stderr) => {
        if (e) fail(new Error(String(stderr).trim().split("\n").pop() || e.message));
        else ok(Number(stdout) || 1);
      }));
    return { pdf: await readFile(output), pages };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

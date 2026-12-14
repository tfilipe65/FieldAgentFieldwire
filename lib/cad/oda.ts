import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * DWG → DXF with the free ODA File Converter, the same one Offsider Estimator uses on the office server
 * (/usr/local/bin/ODAFileConverter-wrapper, installed by Filipe). It needs a screen even when it shows nothing, so it
 * runs inside xvfb-run. ODA_CONVERTER overrides the path; ODA_XVFB=0 runs it without xvfb-run.
 */
const exe = () => process.env.ODA_CONVERTER || "/usr/local/bin/ODAFileConverter-wrapper";
const useXvfb = () => process.env.ODA_XVFB !== "0";

export const dwgConverterReady = () => existsSync(exe());

function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((ok, fail) =>
    execFile(cmd, args, { timeout: 180_000, maxBuffer: 16 * 1024 * 1024 }, (e) => (e ? fail(new Error(`The DWG converter stopped: ${e.message}`)) : ok())));
}

/** The DXF text a DWG file converts to. Throws NO_CONVERTER when the converter isn't installed. */
export async function dwgToDxf(bytes: Buffer, name: string): Promise<Buffer> {
  if (!dwgConverterReady()) throw new Error("NO_CONVERTER");
  const work = await mkdtemp(join(tmpdir(), "siteagent-dwg-"));
  try {
    const inp = join(work, "in");
    const out = join(work, "out");
    await mkdir(inp);
    await mkdir(out);
    const stem = (name.replace(/\.[^.]*$/, "").replace(/[^A-Za-z0-9 ._()-]/g, "_") || "drawing").slice(0, 80);
    await writeFile(join(inp, `${stem}.dwg`), bytes);
    const args = [inp, out, "ACAD2018", "DXF", "0", "1", "*.DWG"];
    if (useXvfb()) await run("xvfb-run", ["-a", exe(), ...args]);
    else await run(exe(), args);
    const dxf = (await readdir(out)).find((f) => /\.dxf$/i.test(f));
    if (!dxf) throw new Error("The converter made nothing from this file. Is it really a DWG? A newer DWG may need a newer converter.");
    return await readFile(join(out, dxf));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

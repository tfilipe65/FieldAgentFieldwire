// Bundles lib/cad/worker.ts (the DWG / DXF / DWFX → PDF conversion) into one file, cad-worker.cjs, that the app runs as a
// separate process. Run by the server deploy before `next build`; run it by hand to try the separate process on your PC.
import { build } from "esbuild";

await build({
  entryPoints: ["lib/cad/worker.ts"],
  outfile: "cad-worker.cjs",
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  logLevel: "warning",
});
console.log("cad-worker.cjs built");

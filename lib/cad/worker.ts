/**
 * Runs in a process of its own (scripts/build-cad-worker.mjs bundles it to cad-worker.cjs): a big drawing keeps one
 * process busy for a minute and holds over a gigabyte, and the app must go on serving everybody meanwhile.
 * Usage: node cad-worker.cjs <input file> <original name> <output pdf>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { convertCadHere } from "./convert";

async function main() {
  const [, , input, name, output] = process.argv;
  const r = await convertCadHere(readFileSync(input!), name!);
  writeFileSync(output!, r.pdf);
  process.stdout.write(String(r.pages));
}

main().then(
  () => process.exit(0),
  (e) => {
    process.stderr.write(e instanceof Error ? e.message : String(e));
    process.exit(1);
  },
);

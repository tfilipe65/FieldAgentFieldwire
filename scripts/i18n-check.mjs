// Checks the Portuguese texts. Run: node scripts/i18n-check.mjs
//  - every t("...") / t('...') / t(`...`) with a plain English text in app/ and lib/ must have a Portuguese text
//  - the same English text must not be translated two different ways in two files
//  - placeholders such as {n} must appear in both texts
import { readFileSync, readdirSync, statSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const walk = (d) => readdirSync(d).flatMap((n) => { const p = path.join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });

// the dictionaries, one per area
const dict = new Map(), clashes = [], badVars = [];
for (const f of walk(path.join(root, "lib", "i18n", "pt")).filter((x) => /\.ts$/.test(x) && !/index\.ts$/.test(x))) {
  const src = readFileSync(f, "utf8");
  const re = /^\s*"((?:[^"\\]|\\.)*)"\s*:\s*"((?:[^"\\]|\\.)*)"\s*,?\s*$/gm;
  let m;
  while ((m = re.exec(src))) {
    const k = JSON.parse(`"${m[1]}"`), v = JSON.parse(`"${m[2]}"`);
    if (dict.has(k) && dict.get(k).v !== v) clashes.push(`${k}\n    ${dict.get(k).f}: ${dict.get(k).v}\n    ${path.basename(f)}: ${v}`);
    dict.set(k, { v, f: path.basename(f) });
    const vars = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    if (vars(k) !== vars(v)) badVars.push(`${k}  ->  ${v}`);
  }
}

// every t("...") in the code
const used = new Map();
for (const f of [...walk(path.join(root, "app")), ...walk(path.join(root, "lib"))].filter((x) => /\.(ts|tsx)$/.test(x) && !x.includes(`${path.sep}i18n${path.sep}`))) {
  const src = readFileSync(f, "utf8");
  const re = /(?<![\w.])(?:t|tr)\(\s*(?:"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`([^`$\\\n]*)`)/g;
  let m;
  while ((m = re.exec(src))) {
    const text = m[1] ?? m[2] ?? m[3];
    const key = m[1] !== undefined ? JSON.parse(`"${text}"`) : text.replace(/\\'/g, "'");
    if (!used.has(key)) used.set(key, path.relative(root, f));
  }
}
const missing = [...used].filter(([k]) => !dict.has(k));
console.log(`${dict.size} Portuguese texts, ${used.size} different texts used in the code`);
if (missing.length) { console.log(`\nMISSING (${missing.length}):`); for (const [k, f] of missing) console.log(`  ${f}: ${k}`); }
if (clashes.length) { console.log(`\nTRANSLATED TWO WAYS (${clashes.length}):`); for (const c of clashes) console.log("  " + c); }
if (badVars.length) { console.log(`\nPLACEHOLDERS DIFFER (${badVars.length}):`); for (const b of badVars) console.log("  " + b); }
process.exit(missing.length || clashes.length || badVars.length ? 1 : 0);

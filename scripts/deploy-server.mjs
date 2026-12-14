// Put the committed SiteAgent on the office server (agent.algarvebuilders.net). Run on Tony's PC:
//
//   npm run deploy:server
//
// It sends what is committed (git archive HEAD), never uncommitted changes, over SSH (key ~/.ssh/claude-code, as for the
// other office apps), then runs ~/deploy-siteagent.sh on the server: build next to the live version, swap, restart,
// check, and put the old one back if the new one does not answer. The data (database, backups) is never touched.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const HOST = process.env.SITEAGENT_SSH ?? "algbuild@ftp.algarvebuilders.net";
const KEY = process.env.SITEAGENT_SSH_KEY ?? join(homedir(), ".ssh", "claude-code");
// The key has a passphrase kept by the Windows ssh-agent, which only Windows' own OpenSSH talks to (not Git Bash's).
const WIN = "C:\\Windows\\System32\\OpenSSH";
const bin = (n) => (process.platform === "win32" && existsSync(join(WIN, `${n}.exe`)) ? join(WIN, `${n}.exe`) : n);
const ssh = ["-i", KEY, "-o", "BatchMode=yes"];
const run = (cmd, args) => execFileSync(cmd, args, { stdio: "inherit" });

if (execFileSync("git", ["status", "--porcelain", "--untracked-files=no"]).toString().trim()) {
  console.error("There are uncommitted changes. Commit first: only what is committed goes to the server.");
  process.exit(1);
}
const version = JSON.parse(readFileSync("package.json", "utf8")).version;
const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"]).toString().trim();
const tmp = mkdtempSync(join(tmpdir(), "siteagent-deploy-"));

console.log(`== Sending SiteAgent ${version} (${commit})`);
const tar = join(tmp, "siteagent-release.tar.gz");
run("git", ["archive", "--format=tar.gz", "-o", tar, "HEAD"]);
run(bin("scp"), [...ssh, tar, `${HOST}:siteagent-release.tar.gz`]);
// The server script comes with the code, so it is always the one that matches (line endings made Unix-style).
const sh = join(tmp, "deploy-siteagent.sh");
writeFileSync(sh, readFileSync(join("deploy", "deploy-siteagent.sh"), "utf8").replace(/\r\n/g, "\n"));
run(bin("scp"), [...ssh, sh, `${HOST}:deploy-siteagent.sh`]);
console.log("== Building and restarting on the server");
run(bin("ssh"), [...ssh, HOST, "chmod +x ~/deploy-siteagent.sh && ~/deploy-siteagent.sh"]);

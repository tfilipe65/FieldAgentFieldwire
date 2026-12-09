# SiteAgent → agent.algarvebuilders.net — everything Filipe needs

SiteAgent is a Next.js web app with an **embedded database (PGlite)**. There is no Postgres server to install: the database is a
folder of files that the app opens itself. That one fact drives most of the notes below.

- **Target address:** https://agent.algarvebuilders.net
- **Source:** https://github.com/tfilipe65/FieldAgentFieldwire (branch `master`), or a `git archive` tarball from Tony
- **Current version:** see `package.json` (`version`); migrations 001–015 in `db/migrations/`
- **Contact for the data and the secret:** Tony

---

## 1. Summary (the 30-second version)

1. DNS: `agent.algarvebuilders.net` → the office server; TLS certificate for it.
2. Node 22+ (Tony builds on 24.23), `npm ci && npm run build`, run **one** process: `npm run start` (port 3350) under PM2.
3. Reverse proxy `agent.algarvebuilders.net` → `127.0.0.1:3350`, **upload limit ≥ 50 MB**, forward `X-Forwarded-Proto`.
4. Environment: `NODE_ENV=production`, `AUTH_SECRET=<long random string or Tony's value>`, `SITEAGENT_DATA_DIR=/home/algbuild/siteagent-data`.
5. Copy Tony's data folder into `SITEAGENT_DATA_DIR` **while the app is stopped**, then start.
6. Nightly backup of the data folder (see §9).

---

## 2. Hard constraints (read before choosing how to run it)

| Constraint | Why |
|---|---|
| **One process only.** PM2 *fork* mode, `instances: 1`. Never cluster, never two copies pointing at the same data folder. | PGlite is a single-process database. A second process opening the same folder corrupts it. |
| **Never copy `db/` while the app is running** (not in a backup, not in a migration). | A live copy is not consistent. Stop, copy, start (takes seconds). |
| **HTTPS is required.** | In production the login cookie is `secure`; over plain http nobody can stay signed in. The proxy must send `X-Forwarded-Proto: https`. |
| **Upload limit ≥ 50 MB at the proxy.** | The app accepts uploads up to 50 MB (`serverActions.bodySizeLimit`). nginx's default 1 MB would break plan/file uploads with a 413. |
| **Keep the working directory = the app folder** when starting. | Migrations are read from `<cwd>/db/migrations` (override with `SITEAGENT_RESOURCES_DIR`). PM2 `--cwd` handles this. |
| **Do NOT set `SITEAGENT_SHUTDOWN_ON_STDIN_CLOSE`.** | That flag is for the Windows desktop shell only; under PM2 it could shut the server down at the wrong moment. |

Memory: modest. Allow ~512 MB–1 GB for the Node process (PGlite runs inside it). Disk: the data folder grows with uploaded plans/photos/files; size it from Tony's current folder plus headroom (§6).

---

## 3. Server preparation

- Linux, user `algbuild` (same as the other apps), PM2 already present.
- Node.js **22 LTS or newer** (Next.js 16 needs ≥ 20.9). `node -v` to confirm.
- No Postgres, no Docker, no extra services needed.
- A free local port. **3350** is the default in `package.json`; use another one if taken (change the `-p` below and the proxy).
- Build tools are not needed (all dependencies are pure JS/WASM; PGlite is WebAssembly, so Linux/Windows data files are compatible).

### Layout (suggested)

```
/home/algbuild/siteagent/            ← the app (replaced on every deploy)
/home/algbuild/siteagent-data/       ← the data (never replaced; this is what matters)
    db/                              ← PGlite database
    files/                           ← uploaded files, plans, photos
    auth-secret                      ← desktop-only file; not used on the server (env AUTH_SECRET is)
    budget-backups/                  ← automatic JSON snapshots made before budget deletes
    project-backups/                 ← automatic snapshots made before a project is deleted
```

---

## 4. Install and build

```bash
cd /home/algbuild
git clone https://github.com/tfilipe65/FieldAgentFieldwire.git siteagent     # or untar Tony's release here
cd siteagent
npm ci --include=dev --no-audit --no-fund
npm run build            # plain `next build` (do NOT set BUILD_STANDALONE; that is for the desktop installer)
```

Test run before PM2 (optional): `PORT=3350 AUTH_SECRET=test SITEAGENT_DATA_DIR=/tmp/sa-test NODE_ENV=production npm run start`
→ http://127.0.0.1:3350/login should answer. (On an empty data folder the app creates the user `tony` / `1265`: this is
only for the test, delete the test folder afterwards.)

---

## 5. Run under PM2

`ecosystem.config.cjs` (in `/home/algbuild/siteagent/`, or equivalent `pm2 start` flags):

```js
module.exports = {
  apps: [{
    name: "siteagent",
    cwd: "/home/algbuild/siteagent",
    script: "npm",
    args: "run start",            // = next start -p 3350
    exec_mode: "fork",
    instances: 1,                 // MUST stay 1
    autorestart: true,
    kill_timeout: 20000,          // give the database time to close on stop/restart
    env: {
      NODE_ENV: "production",
      HOSTNAME: "127.0.0.1",      // listen on localhost only; the proxy is the public face
      PORT: "3350",
      AUTH_SECRET: "<see §7>",
      SITEAGENT_DATA_DIR: "/home/algbuild/siteagent-data"
    }
  }]
};
```

```bash
pm2 start ecosystem.config.cjs
pm2 save
```

(`npm run start` hard-codes `-p 3350`; if you use another port, start with `npx next start -p <port>` instead and keep `PORT` consistent.)

First start applies any new migrations automatically and logs nothing special; check with `pm2 logs siteagent`.

---

## 6. Moving the existing data from Tony's PC (cut-over)

Do this once. Pick a quiet moment; the PC and server must not both be used afterwards (see §11, desktop app).

**On Tony's PC** (Tony does this):
1. Quit SiteAgent completely (tray/taskbar too).
2. Zip the whole folder `C:\Users\tony\AppData\Local\net.algarvebuilders.siteagent`
   (contains `db`, `files`, `auth-secret`, `budget-backups`, `project-backups`). Check its size first and tell Filipe.
   A reference copy of the data already exists at `C:\dev\backups\siteagent-data-REAL-2026-12-06*`.
3. Send the zip to Filipe privately (it contains customer data). Send the `AUTH_SECRET` value (the text inside `auth-secret`) separately.

**On the server** (Filipe):
```bash
pm2 stop siteagent 2>/dev/null || true
mkdir -p /home/algbuild/siteagent-data
unzip siteagent-data.zip -d /home/algbuild/siteagent-data          # so that .../siteagent-data/db exists
ls /home/algbuild/siteagent-data                                   # expect: db  files  (auth-secret, backups folders)
pm2 start siteagent       # (or `pm2 restart`) — migrations run automatically if the server version is newer
```

Check the folder structure: `db` and `files` must sit **directly** inside `SITEAGENT_DATA_DIR` (not in a nested sub-folder created by the unzip).

Permissions: everything owned by `algbuild`, `chmod -R go-rwx /home/algbuild/siteagent-data`.

---

## 7. Environment variables

| Variable | Value | Notes |
|---|---|---|
| `NODE_ENV` | `production` | Required (secure cookie, optimized build). |
| `HOSTNAME` | `127.0.0.1` | Bind to localhost; only the reverse proxy is public. |
| `PORT` | `3350` | Informational with `npm run start`; the port is `-p 3350` in `package.json`. |
| `AUTH_SECRET` | long random string (≥ 32 chars) | Signs the login sessions. **Required** (without it logins fail). Using Tony's value from his `auth-secret` file keeps people signed in after the move; a new value simply makes everyone log in again. Never commit it, never log it. Keep it in the PM2 env / a root-readable file. Generate with `openssl rand -base64 48`. |
| `SITEAGENT_DATA_DIR` | `/home/algbuild/siteagent-data` | Where `db/`, `files/` and the backups live. |
| `SITEAGENT_RESOURCES_DIR` | *(leave unset)* | Only needed if the process is not started inside the app folder. |
| `SITEAGENT_SHUTDOWN_ON_STDIN_CLOSE` | *(leave unset)* | Desktop only. |

---

## 8. Reverse proxy and TLS (example for nginx — adapt to whatever the server uses)

DNS: an `A`/`AAAA` record for `agent.algarvebuilders.net` to the office server. TLS: Let's Encrypt (certbot) or the existing wildcard.

```nginx
server {
    listen 443 ssl http2;
    server_name agent.algarvebuilders.net;
    # ssl_certificate / ssl_certificate_key ...

    client_max_body_size 60m;            # app limit is 50 MB; must NOT be the 1 MB default
    proxy_read_timeout 120s;
    proxy_send_timeout 120s;

    location / {
        proxy_pass http://127.0.0.1:3350;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # The Offsider Estimator posts budgets here. See §10 — keep it small and rate-limited.
    location = /api/offsider/budget {
        client_max_body_size 5m;
        # limit_req zone=siteagent_api burst=10 nodelay;     # define the zone in http{}
        proxy_pass http://127.0.0.1:3350;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
server { listen 80; server_name agent.algarvebuilders.net; return 301 https://$host$request_uri; }
```

Do not put a second login (basic auth) in front of the whole site: the app has its own login and the Estimator endpoint must stay reachable.

---

## 9. Backups (important, and a little different because of PGlite)

What to protect: **the whole `SITEAGENT_DATA_DIR`**.

- `files/` can be copied live (`rsync`); it is just files.
- `db/` must be copied **with the app stopped** (or the backup may be unusable). Suggested nightly job (e.g. 03:00):

```bash
#!/usr/bin/env bash
set -euo pipefail
D=/home/algbuild/siteagent-data
OUT=/home/algbuild/backups/siteagent/$(date +%F)
mkdir -p "$OUT"
pm2 stop siteagent
tar -czf "$OUT/siteagent-data.tar.gz" -C "$D" .
pm2 start siteagent
find /home/algbuild/backups/siteagent -maxdepth 1 -type d -mtime +14 -exec rm -rf {} +
```

Downtime is a few seconds. Copy the archive off the server as well (existing offsite routine, or `rsync` to another machine).

**Restore:** `pm2 stop siteagent`, empty `SITEAGENT_DATA_DIR`, untar the archive into it, `pm2 start siteagent`.

The app also writes its own safety copies before destructive actions (`budget-backups/`, `project-backups/`, as JSON + files): keep them in the backup, never delete them automatically.

---

## 10. Security notes

1. **Offsider budget endpoint `POST /api/offsider/budget` is open to the internet** (it has to be: the Estimator's browser posts to it, and the
   app's login does not apply there). Its only protection is an `Origin` allow-list (localhost, `tauri://localhost`, and
   `https://offsider.algarvebuilders.net`) plus an `X-Offsider: 1` header. Browsers enforce that; a script with `curl` can fake both.
   What a caller can do is only **add rows to the budget inbox** (nothing is applied to a project until a signed-in admin imports it), capped at 1500 lines per post.
   - Minimum: the nginx block above (small body limit + rate limit).
   - Better (small code change, Tony's decision): require a shared token header `X-Offsider-Key`, kept in `.env` on both sides.
2. **First-run user:** if the data folder is ever empty the app seeds `tony` / `1265` (ADMIN). After the real data is in place this never happens; if it ever does, change that password at once (Team → Change my password).
3. **Login throttling:** the app has no built-in brute-force protection. Consider `limit_req` on `/login` (POST) or fail2ban on the proxy log.
4. **`AUTH_SECRET`** compromise = anyone can forge a session. Rotate by changing it (everyone then logs in again).
5. Files at `/files/*` require a signed-in session (401 otherwise). Everything except `/login`, `/api/offsider/*` and the logo/icon assets is behind the login.
6. Keep the data folder `chmod 700`, owned by `algbuild`.

---

## 11. What else changes when SiteAgent moves to the server

- **Offsider Estimator** currently sends budgets to `http://127.0.0.1:47890/api/offsider/budget` (the desktop app on the same PC;
  `src/features/reports/siteAgent.ts`). To deliver to the server it must send to
  `https://agent.algarvebuilders.net/api/offsider/budget`. **This is a code change on the Estimator side (Tony/Claude), not on the server.**
  The server already allows the origin `https://offsider.algarvebuilders.net`. If you give the Estimator a different public address, tell Tony so the allow-list in
  `app/api/offsider/budget/route.ts` is updated.
- **Windows desktop app:** it runs its **own embedded copy** of the app and database. After the cut-over there are two separate databases; changes made in the
  desktop app will **not** reach the server and vice-versa. Decision for Tony: retire the desktop app after the move, or have it simply open the web address
  (needs a small change to the Tauri shell). Until then, do not use both.
- **Updating later:** build the new version next to the old one, swap, restart (same pattern as `deploy-offsider.sh`):
  ```bash
  cd /home/algbuild && rm -rf siteagent-new && git clone --depth 1 https://github.com/tfilipe65/FieldAgentFieldwire.git siteagent-new
  cd siteagent-new && npm ci --include=dev --no-audit --no-fund && npm run build     # old version keeps serving if this fails
  pm2 stop siteagent && rm -rf siteagent-prev && mv siteagent siteagent-prev && mv siteagent-new siteagent
  cp siteagent-prev/ecosystem.config.cjs siteagent/ && pm2 start siteagent/ecosystem.config.cjs && pm2 save
  ```
  New migrations run automatically at the first start. Take the §9 backup first; rollback = swap the folders back and restore the backup (a migrated database is not readable by an older version).
- **Language / users / roles:** all stored in the database; nothing to configure. Accounts and passwords travel with the data.

---

## 12. Acceptance checklist (Filipe → Tony)

- [ ] `https://agent.algarvebuilders.net/login` loads with a valid certificate (http redirects to https).
- [ ] Tony can sign in with his existing account (not a new empty database: the project list shows the real projects).
- [ ] Open a project → Plans / Files: existing files and plans display (the `files/` folder was copied correctly).
- [ ] Upload a file of ~30–40 MB: it succeeds (proxy limit OK).
- [ ] Stay signed in after a page reload (cookie / HTTPS OK).
- [ ] `pm2 describe siteagent` shows **1** instance, status `online`; `pm2 save` done; survives a server reboot (`pm2 startup` configured).
- [ ] Backup job run once by hand and a restore tested into a scratch folder.
- [ ] `curl -i https://agent.algarvebuilders.net/api/offsider/budget -H 'Origin: https://offsider.algarvebuilders.net'` returns 200 `{"app":"SiteAgent","accepts":"budget"}`; the same without an allowed Origin returns 403.
- [ ] Tony confirms the desktop app on the PC is closed/retired (§11).

---

## 13. Quick reference

| Item | Value |
|---|---|
| Public URL | https://agent.algarvebuilders.net |
| App folder | `/home/algbuild/siteagent` |
| Data folder | `/home/algbuild/siteagent-data` (`db/`, `files/`, backups) |
| PM2 name | `siteagent` (fork, 1 instance) |
| Local port | 3350 (127.0.0.1) |
| Start command | `npm run start` (= `next start -p 3350`) |
| Build command | `npm run build` |
| Node | 22 LTS or newer |
| Upload limit | ≥ 50 MB (proxy 60m) |
| Required secret | `AUTH_SECRET` |
| Logs | `pm2 logs siteagent` |

# SiteAgent → agent.algarvebuilders.net — everything Filipe needs (v2, 10/12/2026)

This answers Filipe's request of 10/12/2026 ("Siteagent – pedido ao Tony"). Setup follows his conventions: no Docker, a
**systemd** service behind the **Apache** proxy, a private data folder (chmod 700), its own port, uploaded files in
**Azure Blob Storage**, the database on the server.

SiteAgent is a Next.js web app with an **embedded database (PGlite)**: no Postgres server to install, the database is a
folder of files the app opens itself. That drives several notes below.

- **Address:** https://agent.algarvebuilders.net
- **Source:** https://github.com/tfilipe65/FieldAgentFieldwire (branch `master`) — also supplied as `siteagent-source.tar.gz`
- **Needs:** Node.js 22 LTS or newer (built and tested on 24; Next.js 16 needs ≥ 20.9), npm. Nothing else.

---

## 0. Answers to Filipe's three questions

**1. Source code:** `siteagent-source.tar.gz` (same way as the Accounts Manager), or the GitHub repository above.

**2. The short note**

| Question | Answer |
|---|---|
| Node.js version | 22 LTS or newer |
| Start command | `node node_modules/next/dist/bin/next start -p $PORT -H 127.0.0.1` (same as `npm run start`, which fixes the port at 3350) |
| Build | `npm ci --include=dev && npm run build` (once per release, on the server) |
| Port | free choice; default **3350**; bind to 127.0.0.1 only |
| One instance? | **Yes: exactly one process on one data folder.** PGlite is single-process; two processes on the same `db/` corrupt it. Never run two copies, never cluster. |
| Where is the database | `$SITEAGENT_DATA_DIR/db` (embedded PostgreSQL 18 files) |
| Settings it reads | see §6 (all in one `EnvironmentFile`, mode 600) |
| Anything else not in the package | No Microsoft sign-in, no e-mail, no other services: users and passwords are in the database (seeded accounts travel with it). The only outside connections are Azure Blob (this app → Azure) and the Offsider Estimator posting budgets to `/api/offsider/budget` (§9). |

**3. Check of the package (done by Tony, 10/12/2026)** — the zip you received is a consistent copy (the app was closed when it was made):
- **Project backup is complete, and empty on purpose.** `project-backups/1054-VDL-project2-…` is the backup of a project ("1054 VDL", project id 2) that was deleted on 07/12. That project **had no uploaded files** (its `files` table is empty), so an empty `files/` folder and no file references in `data.json` are correct. The same JSON lists 28 tables (36 budget lines, 294 budget items, 6 form templates, …).
- **The main `files/` folder matches the zip: 10 files.** The database (`files` table) refers to **8** of them (2 plan SVGs, 1 DOCX, 2 safety-report PDFs, 2 trade PDFs, 1 JPEG; all 8 exist, sizes match the database). The other **2 SVGs** (`4d6f4d63-…svg`, `979dedd3-…svg`) are almost certainly leftovers of an earlier sample project: no database row points to them. The migration script copies them too (nothing is lost) and lists them as "not used".
- Database fingerprint of the zip (see §8): **42 tables, 272 rows, overall fingerprint `b23d5ccac02a43a7`**. After you load it on the server, `node scripts/db-fingerprint.mjs <data folder>` must print the same.

---

## 1. Hard constraints

| Constraint | Why |
|---|---|
| **One process only** on the data folder | PGlite is single-process. |
| **Never copy `db/` while the app runs** (backup, migration) | A live copy is not consistent. Stop the service, copy, start (seconds). |
| **HTTPS** at Apache | In production the login cookie is `secure`; over plain http nobody stays signed in. |
| **`ProxyPreserveHost On`** | The app checks the browser's `Origin` against the `Host` header for form submissions; a rewritten Host makes uploads and saves fail. |
| **Upload limit ≥ 50 MB at Apache** (`LimitRequestBody`) | The app accepts uploads up to 50 MB (default per-file limit 25 MB, §6). |
| **Start inside the app folder** (`WorkingDirectory`) | Migrations are read from `<cwd>/db/migrations` and applied automatically at start. |
| **Don't set `SITEAGENT_SHUTDOWN_ON_STDIN_CLOSE`** | Desktop-only flag. |

Memory: allow ~512 MB–1 GB. Disk: only the database (58 MB now) and backups; the attachments live in Azure.

---

## 2. Install (as `algbuild`, like the Accounts Manager)

```bash
cd /home/algbuild
mkdir siteagent && tar -xzf siteagent-source.tar.gz -C siteagent      # or: git clone https://github.com/tfilipe65/FieldAgentFieldwire.git siteagent
cd siteagent
npm ci --include=dev --no-audit --no-fund
npm run build
mkdir -p /home/algbuild/siteagent-data && chmod 700 /home/algbuild/siteagent-data
```

## 3. Environment file `/home/algbuild/siteagent.env` (chmod 600)

```ini
NODE_ENV=production
PORT=3350
HOSTNAME=127.0.0.1
AUTH_SECRET=<long random string, see §6>
SITEAGENT_DATA_DIR=/home/algbuild/siteagent-data

STORAGE_BACKEND=azure-blob
AZURE_STORAGE_CONNECTION_STRING=<from Nuno, private channel>
AZURE_STORAGE_CONTAINER=siteagent-files

# optional
SITEAGENT_MAX_UPLOAD_MB=25
SITEAGENT_MAX_PLAN_MB=40
```

## 4. systemd service `/etc/systemd/system/siteagent.service`

```ini
[Unit]
Description=SiteAgent (agent.algarvebuilders.net)
After=network.target

[Service]
User=algbuild
WorkingDirectory=/home/algbuild/siteagent
EnvironmentFile=/home/algbuild/siteagent.env
ExecStart=/usr/bin/node node_modules/next/dist/bin/next start -p ${PORT} -H 127.0.0.1
Restart=always            # not on-failure: updates restart the app by stopping it cleanly (no sudo), systemd must start it again
RestartSec=5
KillSignal=SIGTERM
TimeoutStopSec=30

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now siteagent
journalctl -u siteagent -f          # logs
```
(Adjust the `node` path to `which node`; if node is installed through nvm, use its absolute path.)

## 5. Apache (reverse proxy + TLS)

Needs `mod_ssl mod_proxy mod_proxy_http mod_headers` (and `mod_rewrite` for the http→https redirect).

```apache
<VirtualHost *:80>
    ServerName agent.algarvebuilders.net
    RewriteEngine On
    RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [R=301,L]
</VirtualHost>

<VirtualHost *:443>
    ServerName agent.algarvebuilders.net
    SSLEngine on
    # SSLCertificateFile / SSLCertificateKeyFile ... (same as the other subdomains / certbot)

    LimitRequestBody 62914560             # 60 MB (the app limit is 50 MB); Apache's default is unlimited, some setups set less
    ProxyPreserveHost On
    ProxyTimeout 120
    RequestHeader set X-Forwarded-Proto "https"
    ProxyPass        / http://127.0.0.1:3350/
    ProxyPassReverse / http://127.0.0.1:3350/
</VirtualHost>
```

Do not add a second login (Basic auth) in front: the app has its own login and the Estimator endpoint must stay reachable.

---

## 6. Settings (every environment variable the app reads)

| Variable | Value | Notes |
|---|---|---|
| `NODE_ENV` | `production` | Required. |
| `PORT` | e.g. `3350` | Used by the unit's `ExecStart`. |
| `HOSTNAME` | `127.0.0.1` | Listen on localhost only. |
| `AUTH_SECRET` | ≥ 32 random chars | **Required.** Signs login sessions. Using Tony's value (text inside the `auth-secret` file on his PC; he sends it privately) keeps people signed in; a new value just makes everybody log in again. Generate: `openssl rand -base64 48`. |
| `SITEAGENT_DATA_DIR` | `/home/algbuild/siteagent-data` | Holds `db/`, `budget-backups/`, `project-backups/` (and `files/` only when `STORAGE_BACKEND=local`). |
| `STORAGE_BACKEND` | `azure-blob` (server) / `local` (default: desktop, development) | Anything else = the app refuses to save. |
| `AZURE_STORAGE_CONNECTION_STRING` | from Nuno | A connection string, or a key/SAS limited to that container. Needs read, write, delete, list on the container. |
| `AZURE_STORAGE_CONTAINER` | `siteagent-files` | Must exist already and be **private**; the app never creates it. |
| `SITEAGENT_MAX_UPLOAD_MB` | default `25` (max 50) | Per-file limit for photos, files, attachments, safety reports. Shown in the upload forms. |
| `SITEAGENT_MAX_PLAN_MB` | default `40` (max 50) | Per-file limit for plan sheets. |
| `SITEAGENT_RESOURCES_DIR` | leave unset | Only if the process is not started in the app folder. |

---

## 7. Azure Blob storage (how the app uses it)

- **Upload:** the app sends the file to the private container and stores only the blob name (a UUID plus extension, e.g. `0e3238da-….svg`) in the database. Content type is stored on the blob; the original file name is kept in the database and as blob metadata.
- **Open / download:** the app checks that the user is signed in and on that project, then **streams the blob through the server**. The browser never receives an Azure link. So **no CORS rule and no SAS links are needed** and the container must have **no public access**.
- **Delete:** deleting a file in the app **removes the blob** (a hard delete from the app's point of view). Recovery relies on the container's **soft delete**: please ask Nuno for **soft delete ≥ 30 days** (versioning optional). Deleting a whole project removes its blobs the same way.
- **No local fallback:** with `STORAGE_BACKEND=azure-blob`, a missing setting or an unreachable Azure shows a clear error ("could not be saved to file storage… nothing was uploaded" / "File storage is not reachable…", HTTP 502) after a few seconds of retrying. Nothing is ever written to the server disk instead.
- Project "delete" backups (`project-backups/`) contain the project's data as JSON; with Azure, the attachments are not copied onto the server disk (they stay recoverable through soft delete).

**What Nuno needs to do** (as in Filipe's request): a private container `siteagent-files` (no public access), soft delete enabled (≥ 30 days), and send Filipe a connection string or container-limited key privately.

### Moving the existing files to Azure (nothing may be lost)

`scripts/migrate-files-to-azure.mjs` — run it from the app folder, **with the service stopped** (it reads the database to know which files are used):

```bash
sudo systemctl stop siteagent
node scripts/migrate-files-to-azure.mjs --data-dir /home/algbuild/siteagent-data --env-file /home/algbuild/siteagent.env --dry-run   # only lists (still connects to Azure, to see what is already there)
node scripts/migrate-files-to-azure.mjs --data-dir /home/algbuild/siteagent-data --env-file /home/algbuild/siteagent.env             # uploads + verifies
sudo systemctl start siteagent
```

What it does: reads `files/` and the `files` table; uploads each file under its **own name** (so the database references stay valid; no database change is needed); **dry-run** mode; **safe to run again** (a file already in the container with identical content is skipped; a different file under the same name stops with an error and is never overwritten); after each upload it downloads the blob and **checks size and SHA-256 against the local copy**; prints `uploaded / skipped / failed` and exits `0` only when clean. It never deletes anything locally. Expected for Tony's data: 10 local files, 8 database rows, 2 unused SVGs (copied anyway; `--referenced-only` leaves them out). Delete the local `files/` folder only after a clean summary **and** after the acceptance checks in §10 (open a plan, a PDF, a photo).

---

## 8. Loading Tony's data and proving it arrived whole

Tony sends `siteagent-data-for-Filipe.zip` (already done) and the `AUTH_SECRET` separately.

```bash
sudo systemctl stop siteagent 2>/dev/null || true
unzip siteagent-data-for-Filipe.zip -d /home/algbuild/siteagent-data    # db/, files/, project-backups/ directly inside
chmod -R go-rwx /home/algbuild/siteagent-data
cd /home/algbuild/siteagent
node scripts/db-fingerprint.mjs /home/algbuild/siteagent-data           # app stopped
```

The fingerprint tool prints, for every table, the row count and a hash of its content. Expected for this package:
**`42 tables, 272 rows. Overall fingerprint: b23d5ccac02a43a7`** (Tony's reference run on the same zip). If the last line matches, the database arrived whole. Then run the file migration (§7) and start the service. Migrations (001–015) are applied automatically at first start; they are already in this database.

---

## 9. Security notes and the Offsider Estimator

1. **Offsider endpoint `POST /api/offsider/budget`** is open to the internet by design (the Estimator's browser posts to it, no login). Protection: an `Origin` allow-list (localhost, `tauri://localhost`, `https://offsider.algarvebuilders.net`) plus an `X-Offsider: 1` header. Browsers enforce that; `curl` can fake both. A caller can only **add rows to the budget inbox** (nothing is applied until a signed-in admin imports it; max 1500 lines per post). Minimum: in Apache, limit that URL's body to a few MB and rate-limit it (e.g. `mod_evasive`/fail2ban). Better (small code change, Tony's decision): a shared token header.
2. The Estimator (offsider.algarvebuilders.net) now posts to `https://agent.algarvebuilders.net/api/offsider/budget` (committed on Tony's side, deployed once the server works). Nothing to configure on the server.
3. **First-run user:** if the data folder is ever empty the app creates `tony` / `1265` (ADMIN). With the real data in place this never happens; if it does, change that password at once.
4. **No built-in brute-force protection on the login:** consider fail2ban on the Apache log for `POST /login`.
5. Everything except `/login`, `/api/offsider/*` and the logo files is behind the login; `/files/*` returns 401 without a session.
6. `AUTH_SECRET` and the Azure key live only in `siteagent.env` (600). Rotating `AUTH_SECRET` just signs everybody out.
7. The desktop app on Tony's PC keeps its own separate database (§11).

---

## 10. Acceptance checklist

- [ ] `https://agent.algarvebuilders.net/login` has a valid certificate; http redirects to https.
- [ ] `node scripts/db-fingerprint.mjs …` prints `42 tables, 272 rows … b23d5ccac02a43a7`.
- [ ] File migration summary is clean (`0 failed`); `systemctl status siteagent` is active (one process).
- [ ] Tony signs in with his existing account; the project "Villa Oliveira – Lagos" and its plans, documents and photo open (they now come from Azure).
- [ ] Upload a ~20 MB file, then delete it; in the Azure portal the blob appears and disappears (and is recoverable under "soft deleted blobs").
- [ ] Switch Azure off on purpose (wrong key): the upload shows the clear error and nothing is written under `siteagent-data/`.
- [ ] Reload the page: still signed in (cookie/HTTPS fine). Restart the server (`systemctl restart siteagent`): data intact.
- [ ] `curl -i -H 'Origin: https://offsider.algarvebuilders.net' https://agent.algarvebuilders.net/api/offsider/budget` → 200 `{"app":"SiteAgent","accepts":"budget"}`; without that Origin → 403.
- [ ] Nightly database backup ran once; restore tried into a scratch folder.

---

## 11. Backups, updates, desktop app

**Backups.** What to protect: the data folder's `db/` (and the two backup folders `budget-backups/`, `project-backups/`). Attachments are in Azure (soft delete). `db/` must be copied with the service stopped:

```bash
#!/usr/bin/env bash
set -euo pipefail
D=/home/algbuild/siteagent-data; OUT=/home/algbuild/backups/siteagent/$(date +%F); mkdir -p "$OUT"
sudo systemctl stop siteagent
tar -czf "$OUT/siteagent-data.tar.gz" -C "$D" db budget-backups project-backups 2>/dev/null || tar -czf "$OUT/siteagent-data.tar.gz" -C "$D" db
sudo systemctl start siteagent
find /home/algbuild/backups/siteagent -maxdepth 1 -type d -mtime +14 -exec rm -rf {} +
# then copy "$OUT" OFF the server (rsync/rclone to another machine)
# (needs permission to run systemctl: run it from root's cron, or allow these two commands for algbuild in sudoers)
```
Downtime: a few seconds (run at night). Restore: stop, empty `db/`, untar, start. Keep `budget-backups/` and `project-backups/` (the app writes them before destructive actions).

**Updating (done by Tony from his PC, no sudo, same as the Accounts Manager).** `npm run deploy:server` uploads the committed code, `~/deploy-siteagent.sh` builds it next to the live version, swaps the folders, stops the app with SIGTERM and systemd (`Restart=always`, required) starts it again, checks `http://127.0.0.1:3350/healthz`, and puts the previous version back (`~/siteagent-prev`) if it does not answer. The data folder and `/etc/siteagent.env` are never touched; new migrations run at start. Rollback by hand = swap `siteagent` and `siteagent-prev` and restart. The build uses `next build --webpack`: the server OS (glibc 2.28) cannot load Next's native compiler, so Turbopack does not run there.

**Desktop app on Tony's PC.** It runs its own embedded copy and database: after the cut-over, changes made there will **not** reach the server. Tony retires it (or points it at the web address in a later version). The two must not be used in parallel.

---

## 12. Quick reference

| Item | Value |
|---|---|
| URL | https://agent.algarvebuilders.net |
| App / data / env | `/home/algbuild/siteagent` · `/home/algbuild/siteagent-data` · `/home/algbuild/siteagent.env` |
| Service | `siteagent` (systemd, one instance), `127.0.0.1:3350` |
| Build / start | `npm run build` / `node node_modules/next/dist/bin/next start -p $PORT -H 127.0.0.1` |
| Node | 22 LTS or newer |
| Files | Azure private container `siteagent-files` (soft delete ≥ 30 d) |
| Database | `siteagent-data/db` (embedded; stop the service to copy) |
| Scripts | `scripts/migrate-files-to-azure.mjs`, `scripts/db-fingerprint.mjs` |
| Logs | `journalctl -u siteagent` |

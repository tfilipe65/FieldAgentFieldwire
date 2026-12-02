# FieldAgentFieldwire

A Fieldwire-style field app (plans with task pins, tasks, photos, files, forms, reports, team) that runs
entirely on your PC: Next.js + embedded Postgres (PGlite). Built from scratch, not from SiteAgent.

## Run

    npm install
    npm run dev        # http://localhost:3350

First sign-in: `tony` / `1265` (change it from Team > Change my password). On the Projects page,
**Load sample project** adds a worked example (plans, pins, tasks, a daily report; sample logins
`maria` / `joao` / `client`, password `sample1234`).

Data lives in `%LOCALAPPDATA%\net.algarvebuilders.fieldagent-fieldwire-dev` (dev) or
`...fieldagent-fieldwire` (production), not in this folder. Override with `FAF_DATA_DIR`.

## Renaming the app

All product naming is in `lib/brand.ts` (name, short name, cookie, data folder).
Also rename the folder and `name` in `package.json`.

## What is in

Projects and roles (Admin / Member / Follower), Plans (folders, sheets, versions, compare overlay, pins you can
drag, markups: rectangle/ellipse/line/arrow/freehand/text, measure + set scale), Tasks (P1/P2/P3/Completed/Verified,
categories, tags via `#tag`, `@person`, locations, start/due dates, manpower, cost, checklists, messages, photos,
related tasks, watchers; List / Board with drag-and-drop / Calendar / Gantt views), Photos, Files (25 MB limit),
Forms (6 stock templates + template builder, print to PDF), Messages, Reports (task report, list, status summary,
photo report, CSV), Team, Settings.

## Not done yet

- PDF plans can be viewed but not pinned (upload PNG/JPG/SVG for pins and markups).
- No Windows installer yet (the Tauri packaging from SiteAgentProcore has not been ported).
- No offline sync, e-mail notifications, scheduled reports, custom task statuses or sheet auto-hyperlinks.

# SiteAgent

A field and site-management app that runs entirely on your PC: Next.js + embedded Postgres (PGlite), packaged
for Windows with Tauri. Plans with task pins, tasks, photos, files, forms, reports and team, plus project
controls: milestones, RFIs, submittals, changes, meetings, trades (subcontractors), safety reports and weather.

## Run

    npm install
    npm run dev        # http://localhost:3350

First sign-in: `tony` / `1265` (change it from Team > Change my password). On the Projects page,
**Load sample project** adds a worked example (plans, pins, tasks, a daily report; sample logins
`maria` / `joao` / `client`, password `sample1234`).

Data lives in `%LOCALAPPDATA%\net.algarvebuilders.siteagent-dev` (dev) or
`%LOCALAPPDATA%\net.algarvebuilders.siteagent` (production), not in this folder. Override with `SITEAGENT_DATA_DIR`.

## Languages

The app speaks English and European Portuguese. An EN | PT switch sits in the side menu and on the login page; the choice is
remembered per browser or phone. Texts are written in English in the code as `t("...")` and the Portuguese is in `lib/i18n/pt/*.ts`
(see `lib/i18n/GUIDE.md`). Check coverage with `node scripts/i18n-check.mjs`.

## Windows installer

    npm run desktop:build

Builds the web app, bundles it with Node and the Tauri shell, and writes
`src-tauri/target/release/bundle/nsis/SiteAgent_0.1.0_x64-setup.exe` (a per-user install, no admin rights needed).
The logo is `branding/logo-icon.png` (also `public/logo.png`, `app/icon.png`, `desktop/icon.png`); `npx tauri icon branding/logo-icon.png`
makes the app icons.

## Renaming the app

All product naming is in `lib/brand.ts` (name, short name, cookie, data folder). The installer name and the data folder
identifier are in `src-tauri/tauri.conf.json`.

## What is in

Projects and roles (Admin / Member / Follower), Plans (folders, sheets, versions, compare overlay, pins you can
drag, markups: rectangle/ellipse/line/arrow/freehand/text, measure + set scale), Tasks (P1/P2/P3/Completed/Verified,
categories, tags via `#tag`, `@person`, locations, start/due dates, manpower, cost, checklists, messages, photos,
related tasks, watchers; List / Board with drag-and-drop / Calendar / Gantt views), Photos, Files (25 MB limit),
Forms (6 stock templates + template builder, print to PDF), Messages, Reports (task report, list, status summary,
photo report, CSV), Team, Settings; Milestones (on the Gantt), RFIs, Submittals, Changes (events and change orders),
Schedule (the programme as a Gantt chart with phases, imported from Excel or MS Project), Budget (by cost code: original budget imported, modifications, approved and pending changes, committed and direct costs), Meetings (minute items stay from week to week until closed), Trades (a page per subcontractor with documents), Safety
(ledger and site safety reports) and Weather.

## Not done yet

- PDF plans can be viewed but not pinned (upload PNG/JPG/SVG for pins and markups).
- No offline sync, e-mail notifications, scheduled reports, custom task statuses or sheet auto-hyperlinks.
- The new sections are not in the Reports / CSV export yet.

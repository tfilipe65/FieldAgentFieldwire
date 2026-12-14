#!/usr/bin/env bash
# Puts a new version of SiteAgent live on the office server (cPanel + systemd, user algbuild).
# From Tony's PC, `npm run deploy:server` uploads the release to ~/siteagent-release.tar.gz and this script to
# ~/deploy-siteagent.sh, then runs it. Runs as the app's own user: no sudo needed.
#
# The new version is unpacked and built NEXT TO the live one (the live site keeps serving). Then the folders are swapped
# and the app is stopped cleanly with SIGTERM; systemd (Restart=always) starts it again from the new folder within
# seconds. If the new version does not answer, the old one is put back.
# The DATA (~/siteagent-data: database, backups) and /etc/siteagent.env are never touched. Database migrations that a new
# version brings run by themselves when it starts.
set -euo pipefail
export PATH="/opt/cpanel/ea-nodejs22/bin:$PATH"

APP="$HOME/siteagent"
NEW="$HOME/siteagent-new"
PREV="$HOME/siteagent-prev"
TAR="$HOME/siteagent-release.tar.gz"
PORT="${SITEAGENT_PORT:-3350}"
UNIT=siteagent
DOMAIN=agent.algarvebuilders.net

die() { printf '\nSTOP: %s\n' "$*" >&2; exit 1; }
[ -f "$TAR" ] || die "No release uploaded ($TAR)."
[ -f "$APP/package.json" ] || die "$APP is not a SiteAgent folder."
systemctl is-active --quiet "$UNIT" || die "The $UNIT service is not running: ask Filipe (this script only replaces a running app)."
# Without sudo the only way to restart is to stop the process and let systemd bring it back: that needs Restart=always.
[ "$(systemctl show -p Restart --value "$UNIT")" = "always" ] || die "The $UNIT unit has Restart=$(systemctl show -p Restart --value "$UNIT"), a clean stop would leave it down. Ask Filipe: set Restart=always in /etc/systemd/system/$UNIT.service, then systemctl daemon-reload."

main_pid() { systemctl show -p MainPID --value "$UNIT"; }
wait_health() { # wait_health <seconds>: the app answers AND its database is open
  for _ in $(seq 1 "$1"); do
    curl -fsS --max-time 5 "http://127.0.0.1:$PORT/healthz" 2>/dev/null | grep -q '^ok' && return 0
    sleep 1
  done
  return 1
}
restart_app() { # stop the app (SIGTERM), systemd starts it again by itself
  local old new
  old=$(main_pid)
  [ -n "$old" ] && [ "$old" != "0" ] && kill -TERM "$old"
  for _ in $(seq 1 90); do
    sleep 1
    new=$(main_pid)
    [ "$new" != "$old" ] && [ "$new" != "0" ] && break
  done
  wait_health 90
}

echo "== Unpacking"
rm -rf "$NEW"; mkdir -p "$NEW"
tar -xzf "$TAR" -C "$NEW"
[ -f "$NEW/package.json" ] || die "The release does not look right (no package.json)."

echo "== Installing and building (the live site keeps running)"
cd "$NEW"
export NEXT_TELEMETRY_DISABLED=1
npm ci --include=dev --no-audit --no-fund
# The DWG / DXF / DWFX converter runs as a process of its own: bundle it next to the app (cad-worker.cjs).
node scripts/build-cad-worker.mjs
# Webpack, not Turbopack: the server OS (glibc 2.28) cannot load Next's native compiler, and Turbopack needs it.
npx next build --webpack
[ -d "$NEW/.next" ] || die "The build produced no .next folder. The live version is untouched."

echo "== Swapping in the new version"
cd "$HOME"
rm -rf "$PREV"
mv "$APP" "$PREV"
mv "$NEW" "$APP"

echo "== Restarting (SIGTERM, then systemd starts the new version)"
if restart_app; then
  echo "Live: $(curl -fsS --max-time 5 "http://127.0.0.1:$PORT/healthz" | tr -d '\n') on 127.0.0.1:$PORT"
  curl -fsS --max-time 20 -o /dev/null -w "Public https://$DOMAIN/login -> %{http_code}\n" "https://$DOMAIN/login" || echo "(public address did not answer from here; check it in the browser)"
  rm -f "$TAR"
  echo "The previous version is kept in $PREV (for a quick way back)."
  exit 0
fi

echo "The new version did not answer: putting the previous one back."
mv "$APP" "$NEW"
mv "$PREV" "$APP"
restart_app || echo "WARNING: the old version has not answered yet either. Check: journalctl -u $UNIT -n 50 (Filipe)"
exit 1

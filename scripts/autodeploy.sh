#!/usr/bin/env bash
# h-1 pull-type auto deploy (run from cron). Deploys origin/main to the nginx site dir, but only once GitHub Actions CI has passed
# for that commit; if the health check fails afterwards it rolls back to the previous commit.
# Layout on h-1:  ~/docker/hit-creature-3d/repo (this clone)  ->  ~/docker/hit-creature-3d/site (served by nginx on :8895)
set -euo pipefail
cd "$(dirname "$0")/.."
SITE="${SITE:-$HOME/docker/hit-creature-3d/site}"
SLUG="hit1023/monster-ship"
FILES="fps.html fps2d.html index.html viewer.html ogp.jpg faces.webp fps.js fps2d.js stages.js audio.js monsters2.js main.js telemetry.js credits.js players.js fx2d.js robots.js scenery.js share.html ogp-card.jpg clip.js"
log() { echo "$(date '+%F %T') $*"; }
sync_site() {
  for f in $FILES; do install -m 644 "$f" "$SITE/$f"; done
  rsync -a --delete sprites/ "$SITE/sprites/"
  rsync -a --delete specimens/ "$SITE/specimens/"
  rsync -a --delete admin/ "$SITE/admin/"   # behind the admin login (see deploy/default.conf); monsters/ lives inside admin/
  rm -rf "$SITE/monsters"
}
# the site holds only the three.js addons someone copied there: a new import that is missing stops the whole game from loading
addons() { local a; for a in $(cat "$SITE"/*.js | grep -oE "from 'three/addons/[^']+'" | cut -d"'" -f2 | sort -u); do curl -fsS -m 3 -o /dev/null "http://127.0.0.1:8895/node_modules/three/examples/jsm/${a#three/addons/}" || { log "missing $a"; return 1; }; done; }
health() { addons || return 1; for _ in $(seq 1 20); do curl -fsS -m 3 http://127.0.0.1:8895/fps.html 2>/dev/null | grep -q "MONSTER SHIP" && curl -fsS -m 3 http://127.0.0.1:8895/stages.js >/dev/null 2>&1 && curl -fsS -m 3 http://127.0.0.1:8895/credits.js >/dev/null 2>&1 && curl -fsS -m 3 http://127.0.0.1:8895/monsters2.js >/dev/null 2>&1 && return 0; sleep 2; done; return 1; }

git fetch -q origin main
OLD=$(git rev-parse HEAD); NEW=$(git rev-parse origin/main)
[ "$OLD" = "$NEW" ] && exit 0

# wait for CI on the new commit (public repo, unauthenticated API: only called when there is something new)
ci=$(curl -fsS -m 10 "https://api.github.com/repos/$SLUG/commits/$NEW/check-runs" 2>/dev/null | python3 -c '
import sys, json
try: runs = json.load(sys.stdin).get("check_runs", [])
except Exception: print("unknown"); sys.exit()
if not runs: print("pending")
elif any(r["status"] != "completed" for r in runs): print("pending")
elif all(r["conclusion"] == "success" for r in runs): print("success")
else: print("failure")') || ci=unknown
case "$ci" in
  success) ;;
  failure) [ -f /tmp/monster-ship-ci-failed-$NEW ] || { log "CI failed for ${NEW:0:7}, not deploying"; touch /tmp/monster-ship-ci-failed-$NEW; }; exit 0 ;;
  *) exit 0 ;;   # pending / unknown: try again on the next cron run
esac

log "deploy ${OLD:0:7} -> ${NEW:0:7}"
git reset -q --hard "$NEW"
if git diff --name-only "$OLD" "$NEW" | grep -q '^package-lock.json$' && command -v npm >/dev/null; then
  npm ci --omit=dev >/dev/null 2>&1 && rsync -a node_modules/three/ "$SITE/node_modules/three/" || log "three update skipped"
fi
sync_site
if health; then
  log "OK ${NEW:0:7}"
else
  log "NG health failed -> rollback to ${OLD:0:7}"
  git reset -q --hard "$OLD"; sync_site
  health && log "rolled back OK" || log "rollback also failed (manual check needed)"
  exit 1
fi

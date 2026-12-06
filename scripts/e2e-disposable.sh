#!/usr/bin/env bash
# Destructive lifecycle test, isolated from the live demo.
# Copies the repo to a temp dir (a "fresh checkout"), runs it as Compose project "heizen-e2e"
# on different host ports with its own volumes, then exercises:
#   clean install -> checks -> setup rerun (no duplicates) -> full restart -> checks
#   -> Grafana stopped (partial MCP result) -> upstream renames reflected by MCP
# and finally removes ONLY the heizen-e2e project and its volumes.
#   scripts/e2e-disposable.sh            (from the repo root; needs Docker + Node 22+)
set -euo pipefail

SRC="$(cd "$(dirname "$0")/.." && pwd)"
# Under $HOME on purpose: Colima (and some other VMs) only share the home directory with the
# Docker VM by default, so bind mounts from /tmp or /var/folders would arrive empty.
WORK="$(mktemp -d "$HOME/.heizen-e2e.XXXXXX")"
PROJECT=heizen-e2e
GW_PORT=18080
MB_PORT=13001

log() { printf '\n\033[1m[e2e] %s\033[0m\n' "$*"; }
cleanup() {
  log "cleanup: removing project $PROJECT (containers + its volumes) and $WORK"
  (cd "$WORK" && docker compose down -v --remove-orphans >/dev/null 2>&1) || true
  rm -rf "$WORK"
}
trap cleanup EXIT

log "fresh copy of the repo -> $WORK"
(cd "$SRC" && git ls-files -co --exclude-standard -z | xargs -0 -I{} rsync -R "{}" "$WORK/")
cd "$WORK"
cp .env.example .env
cat >> .env <<EOF

# e2e overrides: separate project, ports and therefore volumes/images
COMPOSE_PROJECT_NAME=$PROJECT
GATEWAY_PORT=$GW_PORT
METABASE_PORT=$MB_PORT
PUBLIC_BASE_URL=http://localhost:$GW_PORT
METABASE_PUBLIC_URL=http://localhost:$MB_PORT
EOF

wait_ready() {
  for _ in $(seq 1 120); do
    local setup_state app_health
    setup_state=$(docker compose ps -a --format '{{.State}} {{.ExitCode}}' metabase-setup 2>/dev/null || true)
    app_health=$(docker compose ps --format '{{.Health}}' app 2>/dev/null || true)
    if [[ "$setup_state" == "exited "* && "$setup_state" != "exited 0" ]]; then
      docker compose logs metabase-setup | tail -20; echo "metabase-setup failed"; return 1
    fi
    if [[ "$setup_state" == "exited 0" && "$app_health" == "healthy" ]] && curl -fs "http://localhost:$GW_PORT/grafana/api/health" >/dev/null; then
      return 0
    fi
    sleep 5
  done
  echo "stack not ready in time"; docker compose ps -a; return 1
}
mcp() { "$WORK/scripts/mcp-call.sh" "$@"; }
json() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const r=JSON.parse(s);console.log(JSON.stringify($1))})"; }

log "1/6 clean install: docker compose up -d --build"
docker compose up -d --build 2>&1 | grep -E 'Built|Started|Healthy|Exited|Error' || true
wait_ready
docker compose logs metabase-setup | sed 's/^/    /' | tail -12
node scripts/check.mjs

log "2/6 rerun metabase-setup (idempotency): must not create duplicates"
docker compose run --rm metabase-setup 2>&1 | grep -v -E 'Creat|Contain' | sed 's/^/    /'
node scripts/check.mjs | grep -E 'exactly one|passed|FAILED'

log "3/6 full restart: docker compose down (keeping volumes) && up -d"
docker compose down >/dev/null 2>&1
docker compose up -d 2>&1 | grep -E 'Started|Error' | tail -3 || true
wait_ready
node scripts/check.mjs

log "4/6 Grafana stopped: list_dashboards keeps Metabase, names the failed source"
docker compose stop grafana >/dev/null 2>&1
mcp list_dashboards | json 'r.structuredContent'
docker compose start grafana >/dev/null 2>&1

log "5/6 upstream renames are reflected on the next list_dashboards call"
# Grafana: dashboards are file-provisioned, so a rename is a change to the provisioning file.
node -e "const f='grafana/dashboards/revenue.json';const fs=require('fs');const d=JSON.parse(fs.readFileSync(f));d.title='Revenue Overview (renamed in Grafana)';fs.writeFileSync(f,JSON.stringify(d,null,2))"
docker compose restart grafana >/dev/null 2>&1
# Metabase: rename through its API as the admin (what a user would do in the UI).
set -a; . ./.env; set +a
SID=$(curl -fs -X POST "http://localhost:$MB_PORT/api/session" -H 'content-type: application/json' \
  -d "{\"username\":\"$METABASE_ADMIN_EMAIL\",\"password\":\"$METABASE_ADMIN_PASSWORD\"}" | json 'r.id' | tr -d '"')
DASH_ID=$(mcp list_dashboards | json 'r.structuredContent.dashboards.find(d=>d.source==="metabase").product_ref.dashboard_id')
curl -fs -X PUT "http://localhost:$MB_PORT/api/dashboard/$DASH_ID" -H "x-metabase-session: $SID" \
  -H 'content-type: application/json' -d '{"name":"Revenue Explorer (renamed in Metabase)"}' >/dev/null
wait_ready
mcp list_dashboards | json 'r.structuredContent.dashboards.map(d=>d.source+": "+d.title)'

log "6/6 setup rerun after rename keeps the user's title (functional config only)"
docker compose run --rm metabase-setup >/dev/null 2>&1
mcp list_dashboards | json 'r.structuredContent.dashboards.find(d=>d.source==="metabase").title'
mcp get_revenue_summary region=Europe | json '[r.structuredContent.paid_revenue, r.structuredContent.region]'

log "e2e finished OK"

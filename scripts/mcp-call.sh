#!/usr/bin/env bash
# Calls the Heizen MCP server through the official MCP Inspector CLI, using the repo's .mcp.json
# (the same single server entry Claude Code / the Inspector UI use). Run from the repo root.
#   scripts/mcp-call.sh tools/list
#   scripts/mcp-call.sh list_dashboards
#   scripts/mcp-call.sh get_revenue_summary region=Europe
set -euo pipefail
cd "$(dirname "$0")/.."
INSPECTOR="npx -y @modelcontextprotocol/inspector@2.18.0 --cli --config .mcp.json --server heizen-analytics"
if [[ "${1:-}" == "tools/list" ]]; then
  exec $INSPECTOR --method tools/list 2>/dev/null
fi
tool="$1"; shift
args=()
for kv in "$@"; do args+=(--tool-arg "$kv"); done
exec $INSPECTOR --method tools/call --tool-name "$tool" ${args[@]+"${args[@]}"} 2>/dev/null

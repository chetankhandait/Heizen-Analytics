# Heizen Analytics: Grafana + Metabase inside one app, one MCP server over both

An existing app (its own React frontend and Postgres) extended with analytics. **Grafana** and **Metabase** are embedded
as route-level microfrontends inside the host app, both read the app's database through a read-only role, and **one
MCP server** lets an AI client discover the dashboards and query revenue through the products' own APIs.

**Demo video:** https://drive.google.com/file/d/1tiKvcLEpiyk5viLwueM1FdtZsYjFaDjC/view?usp=sharing

The full write-up, with every design decision explained and the complete verification record, is in
[docs/DETAILS.md](docs/DETAILS.md).

**Demo question:** *How much paid revenue did we earn, and how does it vary by region?*
All values are USD and all-time. "Paid" means `status = 'paid'`.

| All regions | North America | **Europe** | APAC | All orders incl. unpaid (the wrong answer) |
|---|---|---|---|---|
| **$4,530.00** | $2,380.00 | **$1,050.00** | $1,100.00 | $5,625.00 |

## Quick start

**Prerequisites:**
- Docker with Compose v2 (Docker Desktop, OrbStack or Colima), with about 4 GB of memory.
- Ports `8080` and `3001` free.
- With Colima, keep the repo under your home directory.

```bash
cp .env.example .env
docker compose up -d --build        # first run ~2–3 min; no manual steps
node scripts/check.mjs              # read-only end-to-end checks -> "All checks passed"
```

The stack is ready when `docker compose ps -a` shows `metabase-setup` **Exited (0)** and `app` **healthy**.
Then open **http://localhost:8080**.

**MCP client.** There is one server entry in `.mcp.json`. Run it from the repo root.

**Tested with Node.js 25.8.0** and Inspector 2.18.0. Inspector officially supports Node 22.23.4+, 24.22.1+ and 26.12.1+;
on 25.x it prints an engine warning but works.

```bash
npx -y @modelcontextprotocol/inspector@2.18.0 --config .mcp.json --server heizen-analytics   # web UI
scripts/mcp-call.sh get_revenue_summary region=Europe                                         # CLI
```

Claude Code (optional) reads the same `.mcp.json`. Open the repo, run `claude`, and approve `heizen-analytics` once.

## Two-minute demo

| # | Action | Expected |
|---|---|---|
| 1 | Open http://localhost:8080 | Overview: 10 orders, 3 regions. **Total paid revenue $4,530.00**, plus a share donut and region bars |
| 2 | Click **Grafana** in the header | `/analytics/grafana`, header stays, frame shows **Connected**. *Paid Revenue (Grafana)*: **$4,530.00**, plus by-region and monthly bars |
| 3 | Click **Metabase** | `/analytics/metabase`. *Paid Revenue (Metabase)*: **$4,530.00** |
| 4 | Metabase **Region** filter → **Europe** → **Add filter** | Total becomes **$1,050.00** |
| 5 | Inspector: **Connect** → **List Tools** | `list_dashboards`, `get_revenue_summary` |
| 6 | Run `list_dashboards` | Both dashboards with their live titles and host URLs `…/analytics/grafana` and `…/analytics/metabase`. `errors: []` |
| 7 | Run `get_revenue_summary` with no arguments | `paid_revenue: 4530`, `currency: "USD"`, `region: "all"` |
| 8 | Run `get_revenue_summary` with `{"region":"Europe"}` | `paid_revenue: 1050`, the same as step 4 |

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    Shell["Host shell (React)<br/>/ · /analytics/grafana · /analytics/metabase"]
    GIF["Grafana iframe<br/>kiosk mode"]
    MWC["Metabase guest embed<br/>signed token"]
  end

  GW["nginx gateway :8080"]
  APP["Host API (Node)<br/>signs embed token"]
  GRAF["Grafana OSS 12.4"]
  META["Metabase OSS 0.65 :3001"]
  VIEW[("Postgres view<br/>analytics.paid_orders")]
  MCP["MCP server (stdio)<br/>list_dashboards · get_revenue_summary"]
  CLIENT["MCP client<br/>Inspector / Claude Code"]

  Shell -->|"/ and /api"| GW
  GIF -->|"/grafana/"| GW
  GW --> APP
  GW --> GRAF
  MWC -->|":3001"| META
  APP -->|app_user| VIEW
  GRAF -->|"analytics_ro (read-only)"| VIEW
  META -->|"analytics_ro (read-only)"| VIEW
  CLIENT -->|"stdio, one server entry"| MCP
  MCP -->|"HTTP API, Viewer"| GRAF
  MCP -->|"HTTP API, non-admin reader"| META
```

The host app and Grafana share port 8080: the nginx gateway serves the app at `/` and Grafana under `/grafana/`. The
Metabase guest embed loads from port 3001.

## Key decisions

- **Route-level microfrontends using each vendor's supported embed.** The host owns navigation and every product has
  its own real URL, so refresh and deep links work. These are full products, not component libraries, so Module
  Federation would not fit.
- **Grafana** is served on a subpath (officially supported), shown in kiosk mode, uses anonymous Viewer access, and is
  provisioned from files in `grafana/` with a fixed uid.
- **Metabase guest embeds** are the free option in 0.65; legacy static embedding is deprecated. The host API signs a
  10-minute token, so the secret never reaches the browser. The Region filter is published as *Editable*.
- **One metric definition.** The view `analytics.paid_orders` defines paid revenue. Grafana and Metabase read it as
  `analytics_ro`, which has SELECT on the `analytics` schema only. Each product keeps its own metadata store, and money
  is stored as integer cents.
- **Idempotent bootstrap and stable discovery.** `metabase-setup` creates or updates objects found by collection plus a
  description marker, never by ID or title. It doesn't overwrite names, so upstream renames survive.
- **MCP: one stdio server with two read-only tools.**
  - `list_dashboards` calls both product APIs. If one is down, it still returns the other's dashboards and names the
    failed source.
  - `get_revenue_summary` runs the same saved question as the dashboard card, using a dedicated non-admin Metabase
    reader. `region` is validated against live data.
  - No arbitrary SQL, no hardcoded results, and no fallback to a direct database query. Upstream calls time out after
    5 seconds.

<details>
<summary><b>Services and pinned versions</b></summary>

| Service | Image | Role |
|---|---|---|
| `postgres` | `postgres:16.16-alpine` | App DB (`app`, `analytics` schemas) plus a separate `metabase` DB for Metabase metadata |
| `grafana` | `grafana/grafana:12.4.16` | Provisioned datasource and dashboard, `/grafana/` subpath |
| `metabase` | `metabase/metabase:v0.65.8.2` | OSS, guest embeds, `127.0.0.1:3001` |
| `metabase-setup` | `node:22.23.5-alpine` | One-shot idempotent API bootstrap |
| `app` | `node:22.23.5-alpine` | React SPA plus a small Express API |
| `gateway` | `nginx:1.30.8-alpine` | `:8080` → app and Grafana |
| `mcp` (profile `tools`) | `node:22.23.5-alpine` | MCP server, started per client session (`docker compose run`) |

`shared/` holds the routes, Grafana uid, Metabase markers and API adapters that the app, setup job and MCP server all import.
</details>

<details>
<summary><b>Which address is used where</b></summary>

| From | To | Address |
|---|---|---|
| Browser | Host app and Grafana | `http://localhost:8080` (Grafana under `/grafana/`, only inside the iframe) |
| Browser | Metabase guest embed | `http://localhost:3001` |
| Containers | Products and DB | Docker service names: `grafana:3000/grafana`, `metabase:3000`, `postgres:5432` |
| MCP results | Host routes | `PUBLIC_BASE_URL` + `/analytics/grafana` or `/analytics/metabase` |
| MCP client | MCP server | `.mcp.json` → `docker compose --profile tools run --rm -i -T mcp`, run from the repo root. No absolute paths |
</details>

<details>
<summary><b>Verification performed</b></summary>

| Check | Result |
|---|---|
| `node scripts/check.mjs` (read-only): stack state, Home, deep links, Grafana value, Metabase objects exactly once, embed default and Europe, MCP tools and values, cross-check | 28/28 on the running demo |
| `scripts/e2e-disposable.sh`, run as its own project on ports 18080/13001 with its own volumes, all removed afterwards | Fresh install 28/28 (including the first on-demand MCP image build). Setup rerun made no duplicates. Restart 28/28. Grafana down → partial MCP result. Renames in both products reflected. Renamed title kept after setup rerun |
| Headless Chrome driving the host app | Both embeds render under the host nav. Metabase Europe filter shows $1,050.00. Refresh and deep links work |
| Claude Code, headless (`claude -p … --mcp-config .mcp.json`), asked to list dashboards and give Europe's paid revenue | Called `list_dashboards`, then `get_revenue_summary({region:"Europe"})`, and answered **$1,050.00** with links to both dashboards. Interactive use still asks once to approve the project server |
</details>

<details>
<summary><b>Limitations and assumptions</b></summary>

- **Local demo setup:** HTTP only, with demo credentials in `.env.example`. Grafana uses anonymous Viewer access; in
  production, use auth-proxy or JWT auth and a Viewer service-account token (`GRAFANA_TOKEN` is supported).
- **Metabase guest embeds on OSS:** they show a "Powered by Metabase" badge, offer no drill-through, and are verified on
  `localhost` origins only.
- **Grafana renames:** the dashboard is file-managed, so rename it in `grafana/dashboards/revenue.json` and restart Grafana.
  The 10-second reload did not fire on the Colima bind mount.
- **Region dropdown:** it lists the regions that existed at bootstrap time. Re-run `docker compose run --rm metabase-setup`
  after adding one. MCP validates regions live on every call.
- **MCP startup:** each MCP session starts a short-lived container (about 2–3 s) and logs into Metabase with a session,
  not an API key.
- **Assumptions:** one currency (USD), all-time scope, pending/refunded/failed orders are not revenue, and the `app`
  schema, its seed data and the host shell stand in for the existing application.
</details>

# Heizen Analytics: one app, Grafana + Metabase inside it, one MCP server over both

> Detailed reference. Start with the short [README](../README.md) for setup and the two-minute demo.

A proof of concept that extends an existing application (its own frontend and Postgres database) with
analytics. **Grafana** and **Metabase** are embedded as route-level microfrontends inside the host app, both read the
app's database through a read-only role, and **one MCP server** lets an AI client discover the dashboards and
query revenue through the products' own APIs.

**Demo question:** *How much paid revenue did we earn, and how does it vary by region?*
All amounts are **USD**, **all-time**, and "paid revenue" means orders with `status = 'paid'`.

| Scope | Paid revenue (USD) |
|---|---|
| **All regions** | **$4,530.00** |
| North America | $2,380.00 |
| **Europe** | **$1,050.00** |
| APAC | $1,100.00 |
| *All orders incl. pending/refunded/failed (the wrong answer)* | *$5,625.00* |

---

## Quick start

**Prerequisites**
- Docker with Compose v2: Docker Desktop, OrbStack or Colima. Give it about 4 GB of memory.
- Node.js **22.23+ or 24.22+**. This is only needed for the MCP Inspector and the check script. The stack itself runs in Docker.
- Ports `8080` and `3001` free on `127.0.0.1`.
- With **Colima**, keep the repo under your home directory. Colima only shares `$HOME` with its VM by default, and the
  stack bind-mounts `db/init`, `grafana/` and `gateway/`.

```bash
cp .env.example .env                        # local-only demo credentials
docker compose up -d --build                # first run: ~2–3 min (Metabase initialises, then is bootstrapped)
docker compose --profile tools build mcp    # optional: pre-build the MCP server image
```

The stack is ready when `docker compose ps -a` shows `metabase-setup` as **Exited (0)** and `app` as **healthy**.
The `app` service only starts after `metabase-setup` completes successfully.

Open **http://localhost:8080**.

Verify everything, read-only and safe on the running demo:

```bash
node scripts/check.mjs     # stack state, Home, Grafana, Metabase, embed path, MCP; ends with "All checks passed"
```

**There are no manual first-run steps.** Grafana is provisioned from files in `grafana/`. Metabase is bootstrapped through its
REST API by the one-shot `metabase-setup` service: admin user, read-only DB connection, collection, two saved questions, a
dashboard with a region filter, guest embedding, and a non-admin reader user. Re-running it, or restarting the stack,
updates objects in place and never duplicates them.

---

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser · http://localhost:8080"]
    Shell["Host shell (React)<br/>/ · /analytics/grafana · /analytics/metabase"]
    GIF["Grafana iframe<br/>/grafana/d/heizen-revenue?kiosk"]
    MWC["Metabase guest embed<br/>&lt;metabase-dashboard token=…&gt;"]
    Shell --- GIF
    Shell --- MWC
  end

  GW["nginx gateway :8080"]
  APP["Host API (Node)<br/>/api/summary · /api/metabase/embed<br/>signs embed JWT server-side"]
  GRAF["Grafana OSS 12.4<br/>provisioned from files"]
  META["Metabase OSS 0.65<br/>:3001"]

  subgraph PG["PostgreSQL 16"]
    ORD[("app.orders")]
    VIEW[("analytics.paid_orders<br/>single definition of paid revenue")]
    MBDB[("metabase DB<br/>Metabase metadata")]
  end

  Shell -- "/ , /api" --> GW --> APP
  GIF -- "/grafana/" --> GW --> GRAF
  MWC -- "signed token" --> META

  APP -- "app_user" --> VIEW
  GRAF -- "analytics_ro (read-only)" --> VIEW
  META -- "analytics_ro (read-only)" --> VIEW
  VIEW --> ORD
  META --- MBDB

  CLIENT["MCP client<br/>(MCP Inspector / Claude Code)"] -- "stdio · one server entry" --> MCP["heizen-analytics MCP server<br/>list_dashboards · get_revenue_summary"]
  MCP -- "HTTP API (Viewer)" --> GRAF
  MCP -- "HTTP API (non-admin reader)" --> META
```

| Service | Image (pinned) | Role |
|---|---|---|
| `postgres` | `postgres:16.16-alpine` | App database (`app`, `analytics` schemas) plus a separate `metabase` database for Metabase's own metadata |
| `grafana` | `grafana/grafana:12.4.16` | Datasource and dashboard provisioned from `grafana/`. Served under `/grafana/`, anonymous Viewer |
| `metabase` | `metabase/metabase:v0.65.8.2` | OSS edition. Guest embeds enabled. Bound to `127.0.0.1:3001` |
| `metabase-setup` | `node:22.23.5-alpine` | One-shot, idempotent API bootstrap (`metabase-setup/setup.ts`) |
| `app` | `node:22.23.5-alpine` | React SPA plus a small Node API (`app/`) |
| `gateway` | `nginx:1.30.8-alpine` | Port `:8080` for the host app and Grafana. The Metabase guest embed loads from `:3001` |
| `mcp` (profile `tools`) | `node:22.23.5-alpine` | MCP server, started per client session over stdio (`mcp/`) |

`shared/` holds the contract all three Node programs import: host routes, the Grafana dashboard uid, Metabase discovery
markers, and the small Grafana/Metabase API adapters. It is a single source of truth, not duplicated constants.

### URLs: which name is used where

| Who connects | To | Address |
|---|---|---|
| Browser | Host app and Grafana | `http://localhost:8080` (Grafana under `/grafana/`, only ever inside the iframe) |
| Browser | Metabase guest embed | `http://localhost:3001` (`METABASE_PUBLIC_URL`, also Metabase's `MB_SITE_URL`) |
| Containers (app, setup, MCP) | Grafana / Metabase / Postgres | Docker service names: `http://grafana:3000/grafana`, `http://metabase:3000`, `postgres:5432` |
| MCP results returned to the client | Host routes | `PUBLIC_BASE_URL` + `/analytics/grafana` or `/analytics/metabase` |
| MCP client machine | MCP server | `docker compose … run mcp`, resolved from the repo root through `.mcp.json`. No absolute paths |

---

## Key design decisions

**1. Route-level microfrontends with each vendor's supported embed mechanism, not Module Federation.**
Grafana and Metabase are full applications, not component libraries. Embedding them at the route level keeps each
product upgradable and isolated (its own JS, CSS and auth), while the host owns navigation. The host nav stays mounted, and
the product renders below it. Every host route is a real URL, so deep links and refresh work through the SPA history fallback.

**2. Grafana: same-origin subpath plus kiosk mode, provisioned from version control.**
Grafana officially supports `serve_from_sub_path`, so the gateway serves it at `/grafana/` on the host origin. That gives
one origin, no third-party-cookie or framing issues, and `?kiosk` hides Grafana's own chrome so the host nav is the only
nav. The datasource and the dashboard (fixed uid `heizen-revenue`) are files in `grafana/`. Restarts re-apply them in place.

**3. Metabase: guest embeds with a server-signed token.**
In Metabase 0.65 the free (OSS) embedding option is **guest embeds**. Legacy static embedding is deprecated. The host API
resolves the demo dashboard and signs a 10-minute JWT `{resource:{dashboard:id}, params:{}}` with the embedding secret.
The browser receives only the token. It never gets the secret or a Metabase session. The `region` filter is published as
*Editable*, so viewers can change it. Metabase is not proxied under a subpath: guest embeds work cross-origin, and
subpath-hosting Metabase adds rewrite complexity for no demo benefit.

**4. One definition of the metric, read-only access, separate metadata.**
`analytics.paid_orders` (a view) is the only place "paid" is defined. Home, both Grafana panels, both Metabase questions, and
therefore MCP, all read it. Grafana and Metabase connect as `analytics_ro`, which has `SELECT` on schema `analytics` only
(no access to `app.*`) and `default_transaction_read_only`. Metabase's application data lives in its own `metabase`
database, and Grafana's in its own volume. Money is stored as integer cents.

**5. Stable discovery instead of assumed IDs or titles.**
Grafana is found by its provisioned **uid**. Metabase objects are found by a fixed **collection** ("Heizen Analytics")
plus a **marker in the description** (`[heizen:dashboard:revenue]`, `[heizen:card:paid_revenue_total]`, …). On this
instance the saved questions got ids 40/41, not 1, because Metabase's sample content takes the low ids. Titles are free to
change upstream: the bootstrap re-asserts only functional config (SQL, filter wiring, embedding) and never overwrites names.

**6. MCP: one stdio server, two read-only tools, product APIs only.**
- `list_dashboards()` calls the Grafana and Metabase APIs in parallel (`Promise.allSettled`) and returns each dashboard's
  *current* title, source product, and host URL. If one product is down, its error is reported under `errors` and the
  other product's result is still returned.
- `get_revenue_summary({ region? })` runs **the same saved Metabase question** that backs the dashboard's total card
  (`POST /api/card/:id/query`). The MCP number is therefore governed by the same definition and permissions as the
  dashboard. `region` is validated with zod (format and length) and then against the regions Metabase actually reports,
  case-insensitively. An unknown region returns an error listing the valid ones.
- There are no hardcoded results and no silent fallback to a direct DB query: if Metabase fails, the tool fails and says so.
  Upstream calls have 5 s timeouts.
- Least privilege: Grafana is read as Viewer (an optional `GRAFANA_TOKEN` service-account token is supported), and
  Metabase as a **non-admin** reader user created by the bootstrap. Admin credentials are only given to `metabase-setup`.
- **Why stdio via `docker compose run`:** the evaluator configures exactly one entry, needs no local build of the server,
  the server reaches the products by Docker service names inside the Compose network, and credentials stay in `.env` and
  container env, never in the client's config.
- **Why this boundary:** discovery plus one governed metric is what an agent needs to answer the demo question and point a
  human to the right dashboard. Arbitrary SQL or dashboard authoring would bypass the BI layer's semantics and permissions.

---

## Connect an MCP client (one server entry)

The repo ships one server entry in `.mcp.json`. Run everything below **from the repo root**.

```json
{ "mcpServers": { "heizen-analytics": {
    "command": "docker",
    "args": ["compose", "--profile", "tools", "run", "--rm", "-i", "-T", "mcp"] } } }
```

**MCP Inspector, web UI:**
```bash
npx -y @modelcontextprotocol/inspector@2.18.0 --config .mcp.json --server heizen-analytics
```
**MCP Inspector, CLI** (the same calls the walkthrough uses):
```bash
npx -y @modelcontextprotocol/inspector@2.18.0 --cli --config .mcp.json --server heizen-analytics --method tools/list
scripts/mcp-call.sh list_dashboards
scripts/mcp-call.sh get_revenue_summary
scripts/mcp-call.sh get_revenue_summary region=Europe
```
**Claude Code (optional):** open the repo folder and run `claude`. Claude Code reads the same project `.mcp.json` and asks once to
approve `heizen-analytics`. You can then ask, for example, *"Which dashboards do we have, and what was Europe's paid revenue?"*

On the first call, Compose builds the `mcp` image if it doesn't exist yet. Run `docker compose --profile tools build mcp` beforehand
to make the first connection instant.

---

## Two-minute walkthrough

| # | Action | Expected |
|---|---|---|
| 1 | Open http://localhost:8080 | **Overview** states the dataset (10 orders, 3 regions, only `paid` counts) and shows **Total paid revenue $4,530.00**, a revenue-share donut (53% / 24% / 23%) and bars North America $2,380.00 / APAC $1,100.00 / Europe $1,050.00 |
| 2 | Click **Grafana** in the header | URL `/analytics/grafana`. The header stays and the frame shows **Connected**. The Grafana dashboard *Paid Revenue (Grafana)* shows **$4,530.00**, bars APAC $1.10K / Europe $1.05K / North America $2.38K, and a monthly trend |
| 3 | Press refresh | The same page reloads directly on `/analytics/grafana` |
| 4 | Click **Metabase** | URL `/analytics/metabase`. *Paid Revenue (Metabase)* shows **$4,530.00** and the by-region bar chart |
| 5 | In Metabase, open the **Region** filter, select **Europe**, click **Add filter** | The total changes to **$1,050.00** and the chart shows only Europe |
| 6 | In a terminal at the repo root: `npx -y @modelcontextprotocol/inspector@2.18.0 --config .mcp.json --server heizen-analytics`, then **Connect** and **List Tools** | Two tools: `list_dashboards`, `get_revenue_summary` |
| 7 | Run `list_dashboards` | Two dashboards: *Paid Revenue (Grafana)* → `http://localhost:8080/analytics/grafana`, and *Paid Revenue (Metabase)* → `http://localhost:8080/analytics/metabase`. `errors: []` |
| 8 | Run `get_revenue_summary` with no arguments | `paid_revenue: 4530`, `"$4,530.00"`, `currency: "USD"`, `region: "all"` (the same as Home, Grafana and Metabase) |
| 9 | Run `get_revenue_summary` with `region = Europe` | `paid_revenue: 1050`, `"$1,050.00"`, `region: "Europe"` (the same as the filtered Metabase dashboard) |

For a CLI-only version of steps 6–9, use `scripts/mcp-call.sh …` as shown above.

---

## Verification

| Check | How | Result |
|---|---|---|
| Stack state, Home, deep links, Grafana API value, Metabase objects exactly once, embed path default and Europe, MCP tools and values, cross-product agreement | `node scripts/check.mjs` (read-only) | 28/28 pass on the running demo |
| Clean install from a fresh copy, setup rerun with no duplicates, full `down`/`up` restart, Grafana stopped (partial MCP result), upstream renames reflected by MCP, setup rerun keeps the renamed title | `scripts/e2e-disposable.sh` uses its own Compose project `heizen-e2e`, ports 18080/13001 and its own volumes, and removes **only** those at the end | passed: fresh install 28/28 (including the first on-demand MCP image build), rerun with no duplicates, restart 28/28, partial result with Grafana down, both renames reflected, renamed title kept after setup rerun |
| Both embeds render in a real browser with the host nav kept. Metabase Region → Europe changes the total from $4,530.00 to $1,050.00. Refresh and direct links on `/analytics/*` work | Headless Chrome (Playwright) driving the host app | passed (run during development; not scripted in the repo) |
| An AI client using the tools end to end | Claude Code, headless (`claude -p … --mcp-config .mcp.json`), asked to list dashboards and give Europe's paid revenue | Called `list_dashboards`, then `get_revenue_summary({region:"Europe"})`, and answered **$1,050.00** with links to both dashboards |

---

## Limitations of the local demo

- **Local and HTTP only**, with demo credentials in `.env.example`. Production would add TLS, a secrets manager and SSO.
- **Grafana anonymous Viewer** serves both the embed and the MCP reads. In production, use Grafana auth-proxy or JWT
  auth tied to the host's login, and a Viewer service-account token for MCP (`GRAFANA_TOKEN` is already supported).
- **Metabase guest embeds on OSS** show a "Powered by Metabase" badge and don't offer drill-through. Per-user data scoping
  would use *locked* parameters in the signed token (or a paid edition's SSO embedding). The embed is verified on
  `localhost` origins only. Other host origins require Metabase's embedding-origin settings.
- **Grafana dashboards are file-managed**: they're read-only in the UI, and a rename is a change to `grafana/dashboards/revenue.json`.
  Grafana re-applies the file on restart. On this machine's Colima bind mount, the 10 s polling reload did not pick up changes,
  so restart Grafana after editing.
- The Metabase Region dropdown lists the regions present **when the bootstrap ran**. Re-run `docker compose run --rm metabase-setup`
  after adding a region. The MCP tool validates against live data on every call.
- The MCP server logs into Metabase with a session per process (no API key), and each client session starts a short-lived container,
  which takes about 2–3 s.
- The Metabase embed logs harmless Content-Security-Policy console warnings about inline handlers.
- MCP Inspector 2.18 declares Node `^22.23.4 || ^24.22.1 || >=26.12.1`.

**Assumptions:** one currency (USD), all-time scope, refunded/failed/pending orders are not revenue, and the "existing application" is
represented by the `app` schema, its seed data, and the host shell.

---

## Repository layout

```
docker-compose.yml        all services, pinned images; `mcp` under profile "tools"
.env.example              local demo settings (copy to .env)
.mcp.json                 the single MCP server entry (Inspector / Claude Code)
db/init/                  roles, schemas, seed, analytics view (runs on first volume creation)
grafana/                  provisioned datasource + dashboard JSON
gateway/nginx.conf        single origin: / and /api -> app, /grafana/ -> Grafana
app/                      host shell (React + Vite) and host API (Express)
metabase-setup/           idempotent Metabase bootstrap
mcp/                      MCP server (official TypeScript SDK, stdio)
shared/                   routes, discovery markers, Grafana/Metabase API adapters
scripts/                  check.mjs (read-only), e2e-disposable.sh, mcp-call.sh
```

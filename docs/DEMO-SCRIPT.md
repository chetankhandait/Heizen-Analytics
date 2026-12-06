# Demo video script (about 2:30)

A narrated screen recording of the end-to-end flow, made with QuickTime (File → New Screen Recording) or Loom.
Every value below comes from the seed data. If a screen shows anything else, stop and run `node scripts/check.mjs`.

## Before you record (5 minutes)

```bash
docker compose up -d                       # stack running
node scripts/check.mjs                     # must end with "All checks passed"
docker compose --profile tools build mcp   # so the first MCP call starts instantly
npx -y @modelcontextprotocol/inspector@2.18.0 --config .mcp.json --server heizen-analytics   # leave it open, connected
```

- Set the browser window to at least 1280×800 and open http://localhost:8080 on the Overview page.
- In Inspector, click **Connect**. The `resources/list` and `prompts/list` errors in its message log are expected,
  because the server only offers tools.
- If you use Claude Code, run `claude` in the repo folder once beforehand and approve `heizen-analytics`.
- Make the terminal and Inspector fonts larger, and close notifications.
- Do one practice run.

## Script

| Time | Screen and action | What to say |
|---|---|---|
| 0:00 | **Overview** at `localhost:8080` | "This is an existing app with its own Postgres database. The question is: how much paid revenue did we earn, and how does it vary by region? The answer is **$4,530**. 'Paid' is defined once, in a single database view, and everything you'll see reads that view." |
| 0:20 | Point at the donut and the bars | "North America $2,380, APAC $1,100, Europe $1,050, which adds up to $4,530. The unpaid orders are excluded. Counting them would give $5,625, the wrong answer." |
| 0:35 | Click **Grafana** in the header | "Grafana is embedded as a microfrontend under the same header and on the same address. The dashboard is configured from files in the repo, and Grafana reads the database through a read-only user. Same total: **$4,530**." |
| 0:55 | Press refresh | "Every page has a real URL, so refreshing or opening it directly works." |
| 1:05 | Click **Metabase** | "Metabase uses guest embedding. My backend signs a short-lived token, so the secret never reaches the browser. It's the same total, **$4,530**." |
| 1:20 | **Region** → **Europe** → **Add filter** | "Let's filter to Europe: **$1,050**. Remember that number." |
| 1:35 | Switch to **MCP Inspector**, click **List Tools** | "For AI clients there is one MCP server, configured with a single entry. It has two read-only tools." |
| 1:45 | Run **list_dashboards** | "This asks the Grafana and Metabase APIs for their dashboards live, with the current titles and links back into the app. If one product is down, it still returns the other and names the one that failed." |
| 2:00 | Run **get_revenue_summary** with region `Europe` | "This runs the same saved Metabase question that's behind the dashboard card: **$1,050**, the same as the filter we just used. No direct database query, no hardcoded number." |
| 2:15 | *(Optional)* Claude Code: *"Use the heizen-analytics tools to list my dashboards and tell me how much paid revenue came from Europe."* | "And here a real AI assistant uses those tools and answers $1,050." |
| 2:25 | The README's architecture diagram | "So: one app, two embedded products, one data definition, and one MCP layer over both. Setup is one command, and a check script verifies all of it." |

## If something goes wrong while recording

| Symptom | Fix |
|---|---|
| A frame shows **Unavailable** | `docker compose ps -a`, then `docker compose up -d` and wait for `app` to be healthy |
| The Metabase filter stops responding | The embed token expires after 10 minutes. If the page has been open longer than that, refresh it before you filter |
| Inspector doesn't connect | Run the Inspector command from the repo root. On first use it builds the `mcp` image, so give it about 30 s |
| The Europe filter still shows $4,530 | Make sure you clicked **Add filter** after selecting Europe |

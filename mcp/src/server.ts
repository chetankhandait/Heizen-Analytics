// Heizen analytics MCP server (stdio).
// One server, two read-only tools, backed by the live Grafana and Metabase HTTP APIs.
// stdout carries only MCP protocol messages; all logging goes to stderr.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { CURRENCY, GRAFANA, HOST_ROUTES, METABASE } from '../../shared/contract.ts';
import { GrafanaClient } from '../../shared/grafana.ts';
import { MetabaseClient } from '../../shared/metabase.ts';

const env = (k: string, fallback?: string) => {
  const v = process.env[k] ?? fallback;
  if (!v) throw new Error(`Missing env ${k}`);
  return v;
};
const log = (...a: unknown[]) => console.error('[heizen-mcp]', ...a);

const PUBLIC_BASE_URL = env('PUBLIC_BASE_URL', 'http://localhost:8080').replace(/\/$/, '');
const TIMEOUT_MS = Number(process.env.UPSTREAM_TIMEOUT_MS ?? 5000);

const grafana = new GrafanaClient({ baseUrl: env('GRAFANA_URL'), token: process.env.GRAFANA_TOKEN, timeoutMs: TIMEOUT_MS });
const metabase = new MetabaseClient({
  baseUrl: env('METABASE_URL'),
  email: env('METABASE_USER_EMAIL'),
  password: env('METABASE_USER_PASSWORD'),
  timeoutMs: TIMEOUT_MS,
});

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: CURRENCY });
const asResult = (payload: Record<string, unknown>, isError = false) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
  structuredContent: payload,
  ...(isError ? { isError: true } : {}),
});
const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

const server = new McpServer({ name: 'heizen-analytics', version: '1.0.0' });

server.registerTool(
  'list_dashboards',
  {
    title: 'List analytics dashboards',
    description:
      'Discovers the demo dashboards live from the Grafana and Metabase APIs and returns their current titles, ' +
      'source product, and the host-application URL where a user can open each one. If a product is unreachable, ' +
      'it is reported under "errors" and results from the other product are still returned.',
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async () => {
    const [g, m] = await Promise.allSettled([grafana.getDemoDashboard(), metabase.findDemoDashboard()]);
    const dashboards: Record<string, unknown>[] = [];
    const errors: { source: string; error: string }[] = [];

    if (g.status === 'fulfilled') {
      dashboards.push({
        source: 'grafana',
        title: g.value.title,
        host_url: PUBLIC_BASE_URL + HOST_ROUTES.grafana,
        product_ref: { dashboard_uid: g.value.uid, folder: g.value.folderTitle ?? null },
      });
    } else errors.push({ source: 'grafana', error: errorMessage(g.reason) });

    if (m.status === 'fulfilled') {
      dashboards.push({
        source: 'metabase',
        title: m.value.name,
        host_url: PUBLIC_BASE_URL + HOST_ROUTES.metabase,
        product_ref: { dashboard_id: m.value.id, collection: METABASE.collectionName },
      });
    } else errors.push({ source: 'metabase', error: errorMessage(m.reason) });

    if (errors.length) log('list_dashboards partial failure:', JSON.stringify(errors));
    return asResult({ dashboards, errors }, dashboards.length === 0);
  },
);

server.registerTool(
  'get_revenue_summary',
  {
    title: 'Get paid revenue summary',
    description:
      'Returns all-time paid revenue (USD) by executing the saved Metabase question behind the "Total paid revenue" ' +
      'dashboard card. Optionally filter to one region (e.g. "Europe"); omit region for the overall total. ' +
      'Region names are validated against the regions Metabase reports.',
    inputSchema: {
      region: z
        .string()
        .trim()
        .min(1)
        .max(64)
        .regex(/^[\p{L}\p{N} .&'-]+$/u, 'letters, digits, spaces and . & \' - only')
        .optional()
        .describe('Region name, e.g. "Europe". Omit for all regions.'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async ({ region }) => {
    try {
      const totalCard = await metabase.requireByMarker('card', METABASE.markers.totalCard);
      let applied: string | null = null;
      if (region) {
        // Validate against live data (the by-region question), not a hardcoded list.
        const byRegion = await metabase.requireByMarker('card', METABASE.markers.byRegionCard);
        const known = (await metabase.runCard(byRegion.id)).rows.map((r) => String(r[0]));
        applied = known.find((k) => k.toLowerCase() === region.toLowerCase()) ?? null;
        if (!applied) {
          return asResult({ error: `Unknown region "${region}"`, valid_regions: known }, true);
        }
      }
      const { rows } = await metabase.runCard(totalCard.id, applied ?? undefined);
      const amount = Number(rows[0]?.[0] ?? 0);
      return asResult({
        paid_revenue: Number(amount.toFixed(2)),
        paid_revenue_formatted: usd.format(amount),
        currency: CURRENCY,
        region: applied ?? 'all',
        scope: 'all-time',
        source: { product: 'metabase', saved_question_id: totalCard.id, saved_question: totalCard.name },
        open_in: PUBLIC_BASE_URL + HOST_ROUTES.metabase,
      });
    } catch (err) {
      // No silent fallback to a direct database query: surface the upstream failure.
      log('get_revenue_summary failed:', errorMessage(err));
      return asResult({ error: errorMessage(err), source: 'metabase' }, true);
    }
  },
);

await server.connect(new StdioServerTransport());
log(`ready (grafana uid ${GRAFANA.dashboardUid}, metabase collection "${METABASE.collectionName}")`);

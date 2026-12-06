// Idempotent Metabase bootstrap. Safe to run on every `docker compose up`:
// creates what is missing, re-asserts functional config (SQL, filter wiring, embedding),
// and never overwrites user-facing titles, so renames done in Metabase survive restarts.
import { randomUUID } from 'node:crypto';
import { fetchJson } from '../shared/http.ts';
import { METABASE } from '../shared/contract.ts';
import { MetabaseClient, templateTagId, type MbItem } from '../shared/metabase.ts';

const env = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`Missing env ${k}`);
  return v;
};
const log = (...a: unknown[]) => console.log('[metabase-setup]', ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const MB_URL = env('METABASE_URL').replace(/\/$/, '');
const mb = new MetabaseClient({
  baseUrl: MB_URL,
  email: env('METABASE_ADMIN_EMAIL'),
  password: env('METABASE_ADMIN_PASSWORD'),
  timeoutMs: 15000,
});

const TAG = METABASE.regionParam;
const REGION_FILTER = `[[WHERE region = {{${TAG}}}]]`;

const CARDS = {
  total: {
    marker: METABASE.markers.totalCard,
    name: 'Total paid revenue (USD)',
    blurb: 'SUM(amount_usd) over analytics.paid_orders; all-time; optional region filter.',
    display: 'scalar',
    sql: `SELECT COALESCE(SUM(amount_usd), 0) AS paid_revenue\nFROM analytics.paid_orders\n${REGION_FILTER}`,
    viz: { 'scalar.field': 'paid_revenue', column_settings: { '["name","paid_revenue"]': { number_style: 'currency', currency: 'USD', decimals: 2 } } },
  },
  byRegion: {
    marker: METABASE.markers.byRegionCard,
    name: 'Paid revenue by region (USD)',
    blurb: 'Paid revenue grouped by region; all-time; optional region filter.',
    display: 'bar',
    sql: `SELECT region, SUM(amount_usd) AS paid_revenue\nFROM analytics.paid_orders\n${REGION_FILTER}\nGROUP BY region\nORDER BY region`,
    viz: {
      'graph.dimensions': ['region'],
      'graph.metrics': ['paid_revenue'],
      'graph.show_values': true,
      column_settings: { '["name","paid_revenue"]': { number_style: 'currency', currency: 'USD', decimals: 2 } },
    },
  },
} as const;

async function waitForHealth() {
  for (let i = 0; i < 120; i++) {
    try {
      const h = await fetchJson('metabase', `${MB_URL}/api/health`, { timeoutMs: 3000 });
      if (h?.status === 'ok') return;
    } catch {}
    await sleep(2500);
  }
  throw new Error('Metabase did not become healthy in time');
}

async function ensureAdmin() {
  const props = await fetchJson('metabase', `${MB_URL}/api/session/properties`);
  if (props['has-user-setup']) {
    log('instance already set up');
    return;
  }
  log('first run: creating admin user');
  await fetchJson('metabase', `${MB_URL}/api/setup`, {
    method: 'POST',
    timeoutMs: 30000,
    body: JSON.stringify({
      token: props['setup-token'],
      user: {
        email: env('METABASE_ADMIN_EMAIL'),
        password: env('METABASE_ADMIN_PASSWORD'),
        first_name: 'Heizen',
        last_name: 'Admin',
        site_name: 'Heizen Analytics',
      },
      prefs: { site_name: 'Heizen Analytics', allow_tracking: false },
    }),
  });
}

async function ensureDatabase(): Promise<number> {
  const details = {
    host: 'postgres',
    port: 5432,
    dbname: 'heizen',
    user: 'analytics_ro',
    password: env('ANALYTICS_RO_PASSWORD'),
    ssl: false,
    'schema-filters-type': 'inclusion',
    'schema-filters-patterns': 'analytics',
  };
  const res = await mb.api<any>('/api/database');
  const list: any[] = Array.isArray(res) ? res : res.data;
  const existing = list.find((d) => d.name === METABASE.databaseName);
  if (existing) {
    await mb.api(`/api/database/${existing.id}`, { method: 'PUT', body: JSON.stringify({ details }), timeoutMs: 30000 });
    log(`database "${METABASE.databaseName}" exists (id ${existing.id})`);
    return existing.id;
  }
  const created = await mb.api<any>('/api/database', {
    method: 'POST',
    timeoutMs: 30000,
    body: JSON.stringify({ engine: 'postgres', name: METABASE.databaseName, details, is_full_sync: true }),
  });
  log(`database created (id ${created.id})`);
  return created.id;
}

async function ensureCollection(): Promise<number> {
  const existing = await mb.findCollection();
  if (existing) return existing.id;
  const created = await mb.api<any>('/api/collection', {
    method: 'POST',
    body: JSON.stringify({ name: METABASE.collectionName, description: 'Demo objects managed by metabase-setup. Do not remove the [heizen:...] markers.' }),
  });
  log(`collection created (id ${created.id})`);
  return created.id;
}

async function ensureCard(def: (typeof CARDS)[keyof typeof CARDS], dbId: number, collectionId: number): Promise<number> {
  const existing = await mb.findByMarker('card', def.marker);
  let tagId = randomUUID();
  if (existing) {
    const full = await mb.api<any>(`/api/card/${existing.id}`);
    tagId = templateTagId(full, TAG) ?? tagId; // keep the tag id stable across reruns
  }
  const functional = {
    display: def.display,
    visualization_settings: def.viz,
    dataset_query: {
      type: 'native',
      database: dbId,
      native: {
        query: def.sql,
        'template-tags': { [TAG]: { id: tagId, name: TAG, 'display-name': 'Region', type: 'text' } },
      },
    },
  };
  if (existing) {
    await mb.api(`/api/card/${existing.id}`, { method: 'PUT', body: JSON.stringify(functional) });
    log(`card ${def.marker} up to date (id ${existing.id})`);
    return existing.id;
  }
  const created = await mb.api<any>('/api/card', {
    method: 'POST',
    body: JSON.stringify({ ...functional, name: def.name, description: `${def.blurb} ${def.marker}`, collection_id: collectionId, type: 'question' }),
  });
  log(`card ${def.marker} created (id ${created.id})`);
  return created.id;
}

async function ensureDashboard(collectionId: number, totalId: number, byRegionId: number): Promise<number> {
  // Dropdown values come from the data itself (via the by-region question), not a hardcoded list.
  const regions = (await mb.runCard(byRegionId)).rows.map((r) => String(r[0]));
  const parameters = [
    {
      id: TAG,
      name: 'Region',
      slug: TAG,
      type: 'string/=',
      sectionId: 'string',
      values_query_type: 'list',
      values_source_type: 'static-list',
      values_source_config: { values: regions },
    },
  ];
  const mapping = (cardId: number) => [{ parameter_id: TAG, card_id: cardId, target: ['variable', ['template-tag', TAG]] }];

  let dash: MbItem | null = await mb.findByMarker('dashboard', METABASE.markers.dashboard);
  if (!dash) {
    dash = await mb.api<any>('/api/dashboard', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Paid Revenue (Metabase)',
        description: `Paid revenue from analytics.paid_orders, USD, all time, filterable by region. ${METABASE.markers.dashboard}`,
        collection_id: collectionId,
      }),
    });
    log(`dashboard created (id ${dash!.id})`);
  }
  const current = await mb.api<any>(`/api/dashboard/${dash!.id}`);
  const existingByCard = new Map<number, number>((current.dashcards ?? []).map((dc: any) => [dc.card_id, dc.id]));
  let tmp = -1;
  const dashcards = [
    { card_id: totalId, row: 0, col: 0, size_x: 8, size_y: 4 },
    { card_id: byRegionId, row: 0, col: 8, size_x: 16, size_y: 8 },
  ].map((dc) => ({ id: existingByCard.get(dc.card_id) ?? tmp--, ...dc, parameter_mappings: mapping(dc.card_id), visualization_settings: {} }));

  await mb.api(`/api/dashboard/${dash!.id}`, {
    method: 'PUT',
    body: JSON.stringify({ parameters, dashcards, enable_embedding: true, embedding_params: { [TAG]: 'enabled' } }),
  });
  log(`dashboard ${METABASE.markers.dashboard} up to date (id ${dash!.id}); region values: ${regions.join(', ')}`);
  return dash!.id;
}

/** Non-admin user for runtime clients (host app + MCP). Idempotent; keeps the password in sync with .env. */
async function ensureReaderUser() {
  const email = env('METABASE_READER_EMAIL');
  const password = env('METABASE_READER_PASSWORD');
  const res = await mb.api<any>(`/api/user?query=${encodeURIComponent(email)}`);
  const users: any[] = Array.isArray(res) ? res : res.data;
  const existing = users.find((u) => u.email === email);
  if (existing) {
    await mb.api(`/api/user/${existing.id}/password`, { method: 'PUT', body: JSON.stringify({ password }) });
    log(`reader user exists (id ${existing.id}, admin: ${existing.is_superuser})`);
    return;
  }
  const created = await mb.api<any>('/api/user', {
    method: 'POST',
    body: JSON.stringify({ first_name: 'MCP', last_name: 'Reader', email, password }),
  });
  log(`reader user created (id ${created.id}, admin: ${created.is_superuser})`);
}

async function main() {
  await waitForHealth();
  await ensureAdmin();
  await mb.login();
  const dbId = await ensureDatabase();
  const collectionId = await ensureCollection();
  const totalId = await ensureCard(CARDS.total, dbId, collectionId);
  const byRegionId = await ensureCard(CARDS.byRegion, dbId, collectionId);
  const dashboardId = await ensureDashboard(collectionId, totalId, byRegionId);

  await ensureReaderUser();

  // Self-check as the runtime (non-admin) user: discovery + saved-question query must work.
  const reader = new MetabaseClient({ baseUrl: MB_URL, email: env('METABASE_READER_EMAIL'), password: env('METABASE_READER_PASSWORD'), timeoutMs: 15000 });
  const card = await reader.requireByMarker('card', METABASE.markers.totalCard);
  await reader.findDemoDashboard();
  const total = (await reader.runCard(card.id)).rows[0]?.[0];
  log(`self-check (reader): total paid revenue via card ${card.id} = ${total}`);
  log(`done (dashboard ${dashboardId}, cards ${totalId}/${byRegionId})`);
}

main().catch((err) => {
  console.error('[metabase-setup] FAILED:', err?.message ?? err);
  process.exit(1);
});

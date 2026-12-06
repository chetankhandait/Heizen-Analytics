#!/usr/bin/env node
// Read-only end-to-end checks against a running stack. Safe to run on the live demo:
// it only reads (GET/query endpoints) and never changes data or product configuration.
//   node scripts/check.mjs            (from the repo root, after `docker compose up -d --build`)
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// Expected values, computed from db/init/10-schema-and-seed.sql (paid orders only, USD).
const EXPECTED = { total: 4530, europe: 1050, wrongAllOrders: 5625 };

const envFile = Object.fromEntries(
  readFileSync('.env', 'utf8')
    .split('\n')
    .filter((l) => /^[A-Z0-9_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
const BASE = (envFile.PUBLIC_BASE_URL ?? 'http://localhost:8080').replace(/\/$/, '');
const MB = (envFile.METABASE_PUBLIC_URL ?? 'http://localhost:3001').replace(/\/$/, '');

let failures = 0;
const ok = (msg) => console.log(`  ✔ ${msg}`);
const fail = (msg) => {
  failures++;
  console.log(`  ✘ ${msg}`);
};
const expect = (cond, msg, detail = '') => (cond ? ok(msg) : fail(`${msg}${detail ? ` (${detail})` : ''}`));
const section = (t) => console.log(`\n${t}`);

async function http(path, init = {}, base = BASE) {
  const res = await fetch(base + path, { ...init, signal: AbortSignal.timeout(15000) });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, type: res.headers.get('content-type') ?? '', text, json };
}

function mcp(tool, args = {}) {
  const argv = ['-y', '@modelcontextprotocol/inspector@2.18.0', '--cli', '--config', '.mcp.json', '--server', 'heizen-analytics'];
  if (tool === 'tools/list') argv.push('--method', 'tools/list');
  else {
    argv.push('--method', 'tools/call', '--tool-name', tool);
    for (const [k, v] of Object.entries(args)) argv.push('--tool-arg', `${k}=${v}`);
  }
  const r = spawnSync('npx', argv, { encoding: 'utf8', timeout: 120000 });
  if (r.status !== 0) throw new Error(`inspector exited ${r.status}: ${r.stderr.split('\n').slice(-5).join(' ')}`);
  return JSON.parse(r.stdout);
}

async function main() {
  console.log(`Checking ${BASE} (Metabase ${MB})`);

  section('1. Stack state');
  const ps = execFileSync('docker', ['compose', 'ps', '-a', '--format', 'json'], { encoding: 'utf8' })
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l))
    .flat();
  const setup = ps.find((c) => c.Service === 'metabase-setup');
  expect(setup && setup.State === 'exited' && setup.ExitCode === 0, 'metabase-setup exited successfully', setup ? `${setup.State}, exit ${setup.ExitCode}` : 'not found');
  for (const svc of ['postgres', 'grafana', 'metabase', 'app', 'gateway']) {
    const c = ps.find((x) => x.Service === svc);
    expect(c && c.State === 'running', `${svc} running`, c?.Status);
  }

  section('2. Host application (Home + deep links)');
  const summary = await http('/api/summary');
  const homeTotal = Number(summary.json?.paid_revenue);
  expect(homeTotal === EXPECTED.total, `Home total = ${EXPECTED.total.toFixed(2)} USD`, `got ${summary.json?.paid_revenue}`);
  expect(homeTotal !== EXPECTED.wrongAllOrders, 'Home total excludes unpaid orders');
  for (const route of ['/', '/analytics/grafana', '/analytics/metabase']) {
    const r = await http(route);
    expect(r.status === 200 && r.text.includes('id="root"'), `direct GET ${route} serves the host SPA`, `HTTP ${r.status}`);
  }

  section('3. Grafana (through the host origin, anonymous Viewer)');
  const gd = await http('/grafana/api/dashboards/uid/heizen-revenue');
  const grafanaTitle = gd.json?.dashboard?.title;
  expect(gd.status === 200 && gd.json?.meta?.provisioned, `provisioned dashboard found: "${grafanaTitle}"`, `HTTP ${gd.status}`);
  const stat = gd.json?.dashboard?.panels?.find((p) => p.type === 'stat');
  const q = await http('/grafana/api/ds/query', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ queries: stat?.targets ?? [], from: 'now-1h', to: 'now' }),
  });
  const statValue = q.json?.results?.A?.frames?.[0]?.data?.values?.[0]?.[0];
  expect(Number(String(statValue).replace(/[$,]/g, '')) === EXPECTED.total, `Grafana stat panel = ${statValue}`, `HTTP ${q.status}`);

  section('4. Metabase (API + guest-embed path used by the browser)');
  const login = await http('/api/session', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: envFile.METABASE_READER_EMAIL, password: envFile.METABASE_READER_PASSWORD }),
  }, MB);
  const H = { 'x-metabase-session': login.json?.id };
  expect(login.status === 200, 'non-admin reader can log in');
  const colls = (await http('/api/collection', { headers: H }, MB)).json ?? [];
  const demo = colls.filter((c) => c.name === 'Heizen Analytics' && !c.archived && !c.personal_owner_id);
  expect(demo.length === 1, 'exactly one "Heizen Analytics" collection', `found ${demo.length}`);
  const items = async (model) => {
    const r = (await http(`/api/collection/${demo[0]?.id}/items?models=${model}`, { headers: H }, MB)).json;
    return Array.isArray(r) ? r : r?.data ?? [];
  };
  const dashes = await items('dashboard');
  const cards = await items('card');
  const byMarker = (list, m) => list.filter((i) => i.description?.includes(m));
  const mbDash = byMarker(dashes, '[heizen:dashboard:revenue]');
  const totalCard = byMarker(cards, '[heizen:card:paid_revenue_total]');
  expect(mbDash.length === 1, `exactly one demo dashboard: "${mbDash[0]?.name}" (id ${mbDash[0]?.id})`, `found ${mbDash.length}`);
  expect(totalCard.length === 1 && byMarker(cards, '[heizen:card:paid_revenue_by_region]').length === 1, 'exactly one of each demo question');

  const embed = await http('/api/metabase/embed');
  expect(embed.status === 200 && embed.json?.token && !embed.text.includes(envFile.METABASE_EMBEDDING_SECRET_KEY), 'host issues a signed embed token (secret not exposed)');
  const ed = await http(`/api/embed/dashboard/${embed.json?.token}`, {}, MB);
  const dc = ed.json?.dashcards?.find((d) => d.card_id === totalCard[0]?.id);
  for (const [label, qs, want] of [['default', '', EXPECTED.total], ['region=Europe', '?region=Europe', EXPECTED.europe]]) {
    const r = await http(`/api/embed/dashboard/${embed.json?.token}/dashcard/${dc?.id}/card/${dc?.card_id}${qs}`, {}, MB);
    const v = r.json?.data?.rows?.[0]?.[0];
    expect(Number(v) === want, `embedded total card, ${label} = ${want}`, `got ${v}`);
  }

  section('5. MCP (one server entry from .mcp.json, via MCP Inspector CLI)');
  const tools = mcp('tools/list').tools?.map((t) => t.name) ?? [];
  expect(tools.includes('list_dashboards') && tools.includes('get_revenue_summary'), `tools/list -> ${tools.join(', ')}`);
  const ld = mcp('list_dashboards').structuredContent;
  const g = ld?.dashboards?.find((d) => d.source === 'grafana');
  const m = ld?.dashboards?.find((d) => d.source === 'metabase');
  expect(ld?.errors?.length === 0, 'list_dashboards reports no source errors', JSON.stringify(ld?.errors));
  expect(g?.title === grafanaTitle, `Grafana title matches live API: "${g?.title}"`);
  expect(m?.title === mbDash[0]?.name, `Metabase title matches live API: "${m?.title}"`);
  expect(g?.host_url === `${BASE}/analytics/grafana` && m?.host_url === `${BASE}/analytics/metabase`, 'host URLs point at /analytics/* routes');
  const all = mcp('get_revenue_summary').structuredContent;
  expect(all?.paid_revenue === EXPECTED.total && all?.currency === 'USD' && all?.region === 'all', `get_revenue_summary() = ${all?.paid_revenue} ${all?.currency}`);
  const eu = mcp('get_revenue_summary', { region: 'Europe' }).structuredContent;
  expect(eu?.paid_revenue === EXPECTED.europe && eu?.region === 'Europe', `get_revenue_summary({region:"Europe"}) = ${eu?.paid_revenue}`);

  section('6. Cross-check');
  expect(
    [homeTotal, Number(String(statValue).replace(/[$,]/g, '')), all?.paid_revenue].every((v) => v === EXPECTED.total),
    `Home = Grafana = Metabase = MCP = ${EXPECTED.total}`,
  );

  console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error('check aborted:', err.message);
  process.exit(1);
});

import express from 'express';
import pg from 'pg';
import jwt from 'jsonwebtoken';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CURRENCY } from '../../shared/contract.ts';
import { MetabaseClient } from '../../shared/metabase.ts';

const env = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
};

const pool = new pg.Pool({ connectionString: env('DATABASE_URL'), max: 4, statement_timeout: 5000 });
const metabase = new MetabaseClient({
  baseUrl: env('METABASE_URL'),
  email: env('METABASE_ADMIN_EMAIL'),
  password: env('METABASE_ADMIN_PASSWORD'),
});
const METABASE_PUBLIC_URL = env('METABASE_PUBLIC_URL').replace(/\/$/, '');
const EMBED_SECRET = env('METABASE_EMBEDDING_SECRET_KEY'); // never leaves the server

const app = express();
app.disable('x-powered-by');

app.get('/api/health', (_req, res) => res.json({ ok: true }));

/** Home KPI: reads the same analytics view the BI tools use. */
app.get('/api/summary', async (_req, res) => {
  try {
    const [total, byRegion, all] = await Promise.all([
      pool.query(`SELECT COALESCE(SUM(amount_usd), 0)::text AS paid_revenue, COUNT(*)::int AS paid_orders
                    FROM analytics.paid_orders`),
      pool.query(`SELECT region, SUM(amount_usd)::text AS paid_revenue
                    FROM analytics.paid_orders GROUP BY region ORDER BY region`),
      pool.query(`SELECT COUNT(*)::int AS n FROM app.orders`),
    ]);
    res.json({
      paid_revenue: total.rows[0].paid_revenue,
      currency: CURRENCY,
      scope: 'all-time',
      paid_orders: total.rows[0].paid_orders,
      all_orders: all.rows[0].n,
      by_region: byRegion.rows,
    });
  } catch (err) {
    console.error('summary failed', err);
    res.status(500).json({ error: 'database query failed' });
  }
});

/**
 * Metabase guest embed: resolve the demo dashboard by marker (no hardcoded id), then sign a
 * short-lived token server-side. The browser receives only the signed token.
 */
app.get('/api/metabase/embed', async (_req, res) => {
  try {
    const dashboard = await metabase.findDemoDashboard();
    const token = jwt.sign(
      { resource: { dashboard: dashboard.id }, params: {}, exp: Math.round(Date.now() / 1000) + 10 * 60 },
      EMBED_SECRET,
    );
    res.json({ instanceUrl: METABASE_PUBLIC_URL, dashboardId: dashboard.id, title: dashboard.name, token });
  } catch (err: any) {
    console.error('metabase embed failed', err);
    res.status(502).json({ error: err?.message ?? 'Metabase unavailable' });
  }
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'not found' }));

// Built SPA + history fallback so deep links / refresh on /analytics/* work.
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
app.use(express.static(dist, { index: false }));
app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => console.log(`host app listening on :${port}`));

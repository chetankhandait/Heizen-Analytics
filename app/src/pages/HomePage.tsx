import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { HOST_ROUTES } from '../../../shared/contract.ts';
import { formatUsd, getJson, type Summary } from '../api.ts';
import { PageHeader } from '../PageHeader.tsx';
import { ArrowUpRightIcon, BarsIcon, LayersIcon, TrendIcon } from '../icons.tsx';

/** Blue ramp, darkest for the largest region (same order in donut, legend and bars). */
const SHADES = ['#3f7fe0', '#78aaee', '#b3d0f6', '#d6e5fb'];

type RegionRow = { region: string; amount: number; share: number; color: string };

function toRows(data: Summary): RegionRow[] {
  const total = Number(data.paid_revenue);
  return data.by_region
    .map((r) => ({ region: r.region, amount: Number(r.paid_revenue) }))
    .sort((a, b) => b.amount - a.amount)
    .map((r, i) => ({ ...r, share: total ? r.amount / total : 0, color: SHADES[Math.min(i, SHADES.length - 1)] }));
}

function Donut({ rows, total }: { rows: RegionRow[]; total: number }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="donut">
      <svg viewBox="0 0 140 140" role="img" aria-label="Share of paid revenue by region">
        <circle cx="70" cy="70" r={r} fill="none" stroke="#eef1f5" strokeWidth="15" />
        {rows.map((row) => {
          const len = row.share * c;
          const seg = (
            <circle
              key={row.region}
              cx="70"
              cy="70"
              r={r}
              fill="none"
              stroke={row.color}
              strokeWidth="15"
              strokeDasharray={`${len} ${c - len}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 70 70)"
            />
          );
          offset += len;
          return seg;
        })}
      </svg>
      <div className="donut-center">
        <span className="donut-value money">{formatUsd(total)}</span>
        <span className="donut-label">Total revenue</span>
      </div>
    </div>
  );
}

export function HomePage() {
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getJson<Summary>('/api/summary').then(setData, (e) => setError(String(e.message ?? e)));
  }, []);

  const rows = data ? toRows(data) : [];
  const total = data ? Number(data.paid_revenue) : 0;
  const max = rows[0]?.amount ?? 0;

  return (
    <div className="page">
      <PageHeader title="Revenue overview" subtitle="All time · USD">
        <p className="page-note">
          {data
            ? `${data.all_orders} customer orders across ${data.by_region.length} regions in the app database; `
            : 'Orders from the app database; '}
          only orders with status <code>paid</code> count as revenue (view <code>analytics.paid_orders</code>).
        </p>
      </PageHeader>

      {error && <p className="alert">Could not load revenue: {error}</p>}

      <section className="card kpi">
        <div>
          <span className="kpi-label">
            <span className="dot" /> Total paid revenue
          </span>
          <span className="kpi-value money" data-testid="total-paid-revenue">
            {data ? formatUsd(total) : '—'}
          </span>
          <span className="kpi-sub">Across all regions</span>
        </div>
        <span className="kpi-badge">
          <TrendIcon />
        </span>
      </section>

      <div className="overview-grid">
        <section className="card">
          <div className="card-head">
            <div>
              <h2>Revenue share</h2>
              <p className="card-sub">Breakdown by region</p>
            </div>
          </div>
          {data && (
            <>
              <Donut rows={rows} total={total} />
              <ul className="legend">
                {rows.map((row) => (
                  <li key={row.region}>
                    <span className="legend-name">
                      <span className="dot" style={{ background: row.color }} />
                      {row.region}
                    </span>
                    <span className="legend-pct money">{Math.round(row.share * 100)}%</span>
                    <span className="legend-amt money">{formatUsd(row.amount)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <div>
              <h2>Paid revenue by region</h2>
              <p className="card-sub">Revenue distribution across markets</p>
            </div>
            <span className="tag">USD</span>
          </div>
          {data && (
            <>
              <ul className="bars">
                {rows.map((row) => (
                  <li key={row.region}>
                    <div className="bar-labels">
                      <span>{row.region}</span>
                      <strong className="money">{formatUsd(row.amount)}</strong>
                    </div>
                    <div className="bar-track">
                      <div className="bar-fill" style={{ width: `${max ? (row.amount / max) * 100 : 0}%`, background: row.color }} />
                    </div>
                  </li>
                ))}
              </ul>
              <div className="card-foot">
                <span className="legend-name">
                  <span className="dot" /> Paid revenue
                </span>
                <span className="muted">{rows.length} regions</span>
              </div>
            </>
          )}
        </section>
      </div>

      <nav className="connected" aria-label="Connected analytics">
        <span className="eyebrow">Connected analytics</span>
        <Link to={HOST_ROUTES.grafana} className="link-chip">
          <span className="chip-icon"><BarsIcon width={18} height={18} /></span>
          Open Grafana
          <ArrowUpRightIcon className="chip-arrow" />
        </Link>
        <Link to={HOST_ROUTES.metabase} className="link-chip">
          <span className="chip-icon"><LayersIcon width={18} height={18} /></span>
          Open Metabase
          <ArrowUpRightIcon className="chip-arrow" />
        </Link>
      </nav>
    </div>
  );
}

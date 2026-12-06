import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { HOST_ROUTES } from '../../../shared/contract.ts';
import { formatUsd, getJson, type Summary } from '../api.ts';

export function HomePage() {
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getJson<Summary>('/api/summary').then(setData, (e) => setError(String(e.message ?? e)));
  }, []);

  return (
    <div className="page home">
      <p className="eyebrow">How much paid revenue did we earn, and how does it vary by region?</p>
      <p className="dataset">
        The app database holds {data ? data.all_orders : '…'} customer orders across{' '}
        {data ? data.by_region.length : '…'} regions; only orders with status <code>paid</code> count as revenue
        (defined once in the view <code>analytics.paid_orders</code>, USD, all time).
      </p>

      <section className="kpi" aria-live="polite">
        <span className="kpi-label">Total paid revenue · USD · all time</span>
        {error ? (
          <span className="error">Could not load: {error}</span>
        ) : (
          <span className="kpi-value" data-testid="total-paid-revenue">
            {data ? formatUsd(data.paid_revenue) : '…'}
          </span>
        )}
        {data && <span className="kpi-meta">{data.paid_orders} paid orders · read directly from the app database</span>}
      </section>

      <section className="cards">
        <Link to={HOST_ROUTES.grafana} className="card">
          <h2>Grafana</h2>
          <p>Operational view: total, revenue by region and monthly trend from a provisioned dashboard.</p>
        </Link>
        <Link to={HOST_ROUTES.metabase} className="card">
          <h2>Metabase</h2>
          <p>Self-serve view: the same total with a working region filter, from saved questions.</p>
        </Link>
      </section>
    </div>
  );
}

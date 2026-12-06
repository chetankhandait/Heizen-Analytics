import { NavLink, Outlet } from 'react-router';
import { HOST_ROUTES } from '../../shared/contract.ts';
import { BarsIcon, GridIcon, LayersIcon } from './icons.tsx';

const NAV = [
  { to: HOST_ROUTES.home, label: 'Overview', Icon: GridIcon, end: true },
  { to: HOST_ROUTES.grafana, label: 'Grafana', Icon: BarsIcon, end: false },
  { to: HOST_ROUTES.metabase, label: 'Metabase', Icon: LayersIcon, end: false },
];

/** Persistent host chrome: the header stays mounted while routes swap the page (and embedded product) below it. */
export function Shell() {
  return (
    <div className="shell">
      <header className="topbar">
        <NavLink to={HOST_ROUTES.home} className="wordmark" aria-label="Revenue Workspace home">
          <span className="wordmark-mark">
            <LayersIcon width={18} height={18} />
          </span>
          <span className="wordmark-text">
            <strong>revenue</strong>workspace
          </span>
        </NavLink>
        <nav aria-label="Primary" className="topnav">
          {NAV.map(({ to, label, Icon, end }) => (
            <NavLink key={to} to={to} end={end}>
              <Icon />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}

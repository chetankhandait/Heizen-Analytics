import { NavLink, Outlet } from 'react-router';
import { HOST_ROUTES } from '../../shared/contract.ts';

/** Persistent host chrome: the nav stays mounted while routes swap the embedded product below it. */
export function Shell() {
  return (
    <div className="shell">
      <header className="topbar">
        <span className="brand">Heizen<span className="brand-sub">Analytics</span></span>
        <nav aria-label="Primary">
          <NavLink to={HOST_ROUTES.home} end>Home</NavLink>
          <NavLink to={HOST_ROUTES.grafana}>Grafana</NavLink>
          <NavLink to={HOST_ROUTES.metabase}>Metabase</NavLink>
        </nav>
      </header>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}

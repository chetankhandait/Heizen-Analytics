// Single source of truth shared by the host app, the Metabase bootstrap and the MCP server.
// Nothing here is a generated ID: Grafana uses a provisioned uid, Metabase objects are
// discovered at runtime through a fixed collection name + description markers.

/** Host application routes (browser-facing). Upstream products are only ever loaded inside these. */
export const HOST_ROUTES = {
  home: '/',
  grafana: '/analytics/grafana',
  metabase: '/analytics/metabase',
} as const;

export const CURRENCY = 'USD';

export const GRAFANA = {
  dashboardUid: 'heizen-revenue',
  /** Path prefix under which nginx serves Grafana on the host origin. */
  subPath: '/grafana',
} as const;

export const METABASE = {
  collectionName: 'Heizen Analytics',
  databaseName: 'Heizen App DB (read-only)',
  markers: {
    dashboard: '[heizen:dashboard:revenue]',
    totalCard: '[heizen:card:paid_revenue_total]',
    byRegionCard: '[heizen:card:paid_revenue_by_region]',
  },
  /** Dashboard filter slug == native-query template tag name. */
  regionParam: 'region',
} as const;

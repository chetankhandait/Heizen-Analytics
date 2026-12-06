import { fetchJson } from './http.ts';
import { GRAFANA } from './contract.ts';

export type GrafanaDashboard = { uid: string; title: string; url: string; folderTitle?: string };

/**
 * Minimal Grafana HTTP API adapter (read-only calls only).
 * Auth: a Viewer service-account token if GRAFANA_TOKEN is set; otherwise the same anonymous
 * Viewer access the embedded dashboard uses. It never needs Grafana admin credentials.
 */
export class GrafanaClient {
  baseUrl: string;
  headers: Record<string, string>;
  timeoutMs: number;
  constructor(opts: { baseUrl: string; token?: string; timeoutMs?: number }) {
    this.baseUrl = opts.baseUrl.replace(/\/$/, '');
    this.headers = opts.token ? { authorization: `Bearer ${opts.token}` } : {};
    this.timeoutMs = opts.timeoutMs ?? 5000;
  }

  /** Looks up the provisioned demo dashboard by its stable uid; returns the *current* title. */
  async getDemoDashboard(): Promise<GrafanaDashboard> {
    const body = await fetchJson('grafana', `${this.baseUrl}/api/dashboards/uid/${GRAFANA.dashboardUid}`, {
      headers: this.headers,
      timeoutMs: this.timeoutMs,
    });
    return {
      uid: body.dashboard.uid,
      title: body.dashboard.title,
      url: body.meta?.url,
      folderTitle: body.meta?.folderTitle,
    };
  }
}

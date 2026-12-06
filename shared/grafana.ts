import { fetchJson } from './http.ts';
import { GRAFANA } from './contract.ts';

export type GrafanaDashboard = { uid: string; title: string; url: string; folderTitle?: string };

/** Minimal Grafana HTTP API adapter (basic auth; read-only calls only). */
export class GrafanaClient {
  baseUrl: string;
  auth: string;
  timeoutMs: number;
  constructor(opts: { baseUrl: string; user: string; password: string; timeoutMs?: number }) {
    this.baseUrl = opts.baseUrl.replace(/\/$/, '');
    this.auth = 'Basic ' + Buffer.from(`${opts.user}:${opts.password}`).toString('base64');
    this.timeoutMs = opts.timeoutMs ?? 5000;
  }

  /** Looks up the provisioned demo dashboard by its stable uid; returns the *current* title. */
  async getDemoDashboard(): Promise<GrafanaDashboard> {
    const body = await fetchJson('grafana', `${this.baseUrl}/api/dashboards/uid/${GRAFANA.dashboardUid}`, {
      headers: { authorization: this.auth },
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

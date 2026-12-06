import { fetchJson, UpstreamError } from './http.ts';
import { METABASE } from './contract.ts';

export type MbItem = { id: number; name: string; description: string | null; model?: string };

/**
 * Finds a native-query template tag id on a card. Metabase >= 0.5x stores queries as MBQL 5
 * (`stages[].template-tags` is an array); older payloads use `native.template-tags` (a map).
 */
export function templateTagId(card: any, tagName: string): string | undefined {
  const q = card?.dataset_query ?? {};
  for (const stage of q.stages ?? []) {
    const tags = stage['template-tags'];
    const list = Array.isArray(tags) ? tags : Object.values(tags ?? {});
    const hit = list.find((t: any) => t?.name === tagName);
    if (hit?.id) return hit.id;
  }
  return q.native?.['template-tags']?.[tagName]?.id;
}

/**
 * Minimal Metabase REST adapter shared by the host app, the bootstrap job and the MCP server.
 * Demo objects are discovered by (collection name + description marker), never by numeric id or title,
 * so a fresh install with different generated ids, or a renamed dashboard, still resolves.
 */
export class MetabaseClient {
  baseUrl: string;
  email: string;
  password: string;
  timeoutMs: number;
  session: string | null = null;

  constructor(opts: { baseUrl: string; email: string; password: string; timeoutMs?: number }) {
    this.baseUrl = opts.baseUrl.replace(/\/$/, '');
    this.email = opts.email;
    this.password = opts.password;
    this.timeoutMs = opts.timeoutMs ?? 5000;
  }

  async login(): Promise<void> {
    const body = await fetchJson('metabase', `${this.baseUrl}/api/session`, {
      method: 'POST',
      body: JSON.stringify({ username: this.email, password: this.password }),
      timeoutMs: this.timeoutMs,
    });
    this.session = body.id;
  }

  /** Authenticated call; re-authenticates once if the session expired. */
  async api<T = any>(path: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
    if (!this.session) await this.login();
    const call = () =>
      fetchJson<T>('metabase', `${this.baseUrl}${path}`, {
        timeoutMs: this.timeoutMs,
        ...init,
        headers: { 'x-metabase-session': this.session!, ...((init.headers as Record<string, string>) ?? {}) },
      });
    try {
      return await call();
    } catch (err) {
      if (err instanceof UpstreamError && err.status === 401) {
        await this.login();
        return call();
      }
      throw err;
    }
  }

  async findCollection(): Promise<{ id: number; name: string } | null> {
    const all = await this.api<any[]>('/api/collection');
    const matches = all.filter((c) => c.name === METABASE.collectionName && !c.archived && !c.personal_owner_id);
    matches.sort((a, b) => a.id - b.id);
    return matches[0] ?? null;
  }

  async collectionItems(collectionId: number, model: 'dashboard' | 'card'): Promise<MbItem[]> {
    const res = await this.api<any>(`/api/collection/${collectionId}/items?models=${model}`);
    return (Array.isArray(res) ? res : res.data) as MbItem[];
  }

  /** Returns the object carrying `marker` in its description inside the demo collection, or null. */
  async findByMarker(model: 'dashboard' | 'card', marker: string): Promise<MbItem | null> {
    const collection = await this.findCollection();
    if (!collection) return null;
    const items = (await this.collectionItems(collection.id, model)).filter((i) => i.description?.includes(marker));
    items.sort((a, b) => a.id - b.id);
    return items[0] ?? null;
  }

  async requireByMarker(model: 'dashboard' | 'card', marker: string): Promise<MbItem> {
    const item = await this.findByMarker(model, marker);
    if (!item) {
      throw new UpstreamError(
        'metabase',
        `demo ${model} with marker ${marker} not found in collection "${METABASE.collectionName}" (has metabase-setup completed?)`,
      );
    }
    return item;
  }

  findDemoDashboard() {
    return this.requireByMarker('dashboard', METABASE.markers.dashboard);
  }

  /**
   * Runs a saved question through Metabase's query pipeline (permissions, caching, the card's own SQL).
   * `region` is bound to the card's `region` template tag only when provided.
   */
  async runCard(cardId: number, region?: string): Promise<{ cols: string[]; rows: unknown[][] }> {
    let parameters: unknown[] = [];
    if (region) {
      // The card query API requires the parameter id, which is the card's template-tag id.
      const card = await this.api<any>(`/api/card/${cardId}`);
      const id = templateTagId(card, METABASE.regionParam);
      if (!id) throw new UpstreamError('metabase', `card ${cardId} has no "${METABASE.regionParam}" template tag`);
      parameters = [{ id, type: 'category', target: ['variable', ['template-tag', METABASE.regionParam]], value: region }];
    }
    const res = await this.api<any>(`/api/card/${cardId}/query`, {
      method: 'POST',
      body: JSON.stringify({ parameters }),
      timeoutMs: Math.max(this.timeoutMs, 10000),
    });
    if (res.status && res.status !== 'completed') {
      throw new UpstreamError('metabase', `card ${cardId} query ${res.status}: ${res.error ?? 'unknown error'}`);
    }
    return { cols: res.data.cols.map((c: any) => c.name), rows: res.data.rows };
  }
}

export type Summary = {
  paid_revenue: string;
  currency: string;
  scope: string;
  paid_orders: number;
  all_orders: number;
  by_region: { region: string; paid_revenue: string }[];
};

export async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`);
  return body as T;
}

export const formatUsd = (v: string | number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(v));

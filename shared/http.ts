// Note: files under shared/ run through Node's built-in TypeScript type stripping,
// so they use erasable syntax only (no enums, no constructor parameter properties).

export class UpstreamError extends Error {
  source: string;
  status?: number;
  constructor(source: string, message: string, status?: number) {
    super(`${source}: ${message}`);
    this.source = source;
    this.status = status;
  }
}

/** fetch with a bounded timeout and JSON handling; errors are tagged with the upstream source. */
export async function fetchJson<T = any>(
  source: string,
  url: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const { timeoutMs = 5000, ...rest } = init;
  const path = new URL(url).pathname;
  let res: Response;
  try {
    res = await fetch(url, {
      ...rest,
      headers: { 'content-type': 'application/json', ...((rest.headers as Record<string, string>) ?? {}) },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err: any) {
    const reason = err?.name === 'TimeoutError' ? `timed out after ${timeoutMs}ms` : (err?.cause?.code ?? err?.message ?? String(err));
    throw new UpstreamError(source, `request to ${path} failed (${reason})`);
  }
  const text = await res.text();
  if (!res.ok) {
    throw new UpstreamError(source, `HTTP ${res.status} from ${path}: ${text.slice(0, 200)}`, res.status);
  }
  try {
    return (text ? JSON.parse(text) : null) as T;
  } catch {
    throw new UpstreamError(source, `non-JSON response from ${path}`);
  }
}

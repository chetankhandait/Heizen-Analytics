import { createElement, useEffect, useState } from 'react';
import { getJson } from '../api.ts';

type Embed = { instanceUrl: string; token: string; dashboardId: number; title: string };

declare global {
  interface Window {
    metabaseConfig?: { isGuest: boolean; instanceUrl: string };
  }
}

/** Loads Metabase's guest-embed script once per page; it registers the <metabase-dashboard> element. */
function loadEmbedScript(instanceUrl: string): Promise<void> {
  window.metabaseConfig = { isGuest: true, instanceUrl };
  const src = `${instanceUrl}/app/embed.js`;
  const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
  if (existing) return customElements.whenDefined('metabase-dashboard').then(() => undefined);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`could not load ${src}`));
    document.head.appendChild(s);
  });
}

// Metabase guest embed: the host backend resolves the dashboard and signs a short-lived JWT;
// the browser only ever sees the signed token, never the secret or an admin session.
export function MetabasePage() {
  const [embed, setEmbed] = useState<Embed | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getJson<Embed>('/api/metabase/embed')
      .then(async (e) => {
        await loadEmbedScript(e.instanceUrl);
        if (!cancelled) setEmbed(e);
      })
      .catch((e) => !cancelled && setError(String(e.message ?? e)));
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <p className="embed-status error">Metabase is unavailable: {error}</p>;
  if (!embed) return <p className="embed-status">Loading Metabase dashboard…</p>;
  return (
    <div className="embed-page">
      {createElement('metabase-dashboard', {
        token: embed.token,
        'with-title': 'true',
        'with-downloads': 'false',
        class: 'embed',
        style: { display: 'block' },
      })}
    </div>
  );
}

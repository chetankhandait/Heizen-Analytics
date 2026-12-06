import { createElement, useEffect, useState } from 'react';
import { getJson } from '../api.ts';
import { EmbedFrame, type ConnStatus } from '../EmbedFrame.tsx';
import { PageHeader } from '../PageHeader.tsx';
import { LayersIcon } from '../icons.tsx';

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

  const status: ConnStatus = error ? 'unavailable' : embed ? 'connected' : 'checking';
  return (
    <div className="page">
      <PageHeader title="Metabase" subtitle="Embedded dashboard · guest embed, token signed server-side" />
      <EmbedFrame icon={<LayersIcon width={18} height={18} />} title={embed?.title ?? 'Metabase dashboard'} status={status}>
        {error ? (
          <p className="embed-status">Metabase is unavailable: {error}</p>
        ) : !embed ? (
          <p className="embed-status">Loading Metabase dashboard…</p>
        ) : (
          // The title is shown by the host toolbar; the Region filter and charts are Metabase's own.
          createElement('metabase-dashboard', {
            token: embed.token,
            'with-title': 'false',
            'with-downloads': 'false',
            class: 'embed embed-metabase',
            style: { display: 'block' },
          })
        )}
      </EmbedFrame>
    </div>
  );
}

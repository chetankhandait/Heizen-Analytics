import { useEffect, useState } from 'react';
import { GRAFANA } from '../../../shared/contract.ts';
import { EmbedFrame, type ConnStatus } from '../EmbedFrame.tsx';
import { PageHeader } from '../PageHeader.tsx';
import { BarsIcon } from '../icons.tsx';

// Grafana is served by the gateway under /grafana/ on the host origin and embedded in kiosk mode
// (no Grafana chrome), so the host header remains the only navigation.
const src = `${GRAFANA.subPath}/d/${GRAFANA.dashboardUid}/?orgId=1&kiosk`;

export function GrafanaPage() {
  const [title, setTitle] = useState('Grafana dashboard');
  const [status, setStatus] = useState<ConnStatus>('checking');

  useEffect(() => {
    // Live title + real status from Grafana's API (same anonymous Viewer access as the iframe).
    fetch(`${GRAFANA.subPath}/api/dashboards/uid/${GRAFANA.dashboardUid}`, { signal: AbortSignal.timeout(5000) })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => {
        setTitle(d.dashboard.title);
        setStatus('connected');
      })
      .catch(() => setStatus('unavailable'));
  }, []);

  return (
    <div className="page">
      <PageHeader title="Grafana" subtitle="Embedded dashboard · provisioned from version control" />
      <EmbedFrame icon={<BarsIcon width={18} height={18} />} title={title} status={status}>
        <iframe className="embed embed-grafana" title={`Grafana: ${title}`} src={src} />
      </EmbedFrame>
    </div>
  );
}

import { GRAFANA } from '../../../shared/contract.ts';

// Grafana is served by the gateway under /grafana/ on the host origin and embedded in kiosk mode
// (no Grafana chrome), so the host nav remains the only navigation.
const src = `${GRAFANA.subPath}/d/${GRAFANA.dashboardUid}/?orgId=1&kiosk`;

export function GrafanaPage() {
  return (
    <div className="embed-page">
      <iframe className="embed" title="Grafana: Paid revenue dashboard" src={src} />
    </div>
  );
}

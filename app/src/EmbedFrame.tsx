import type { ReactNode } from 'react';

export type ConnStatus = 'checking' | 'connected' | 'unavailable';

const STATUS_LABEL: Record<ConnStatus, string> = {
  checking: 'Connecting…',
  connected: 'Connected',
  unavailable: 'Unavailable',
};

/** Host-owned frame around a real embedded product: toolbar (live title + real status) and the embed body. */
export function EmbedFrame({
  icon,
  title,
  status,
  children,
}: {
  icon: ReactNode;
  title: string;
  status: ConnStatus;
  children: ReactNode;
}) {
  return (
    <section className="embed-frame">
      <div className="embed-toolbar">
        <span className="embed-title">
          <span className="embed-title-icon">{icon}</span>
          {title}
        </span>
        <span className={`status-pill status-${status}`} role="status">
          <span className="status-dot" />
          {STATUS_LABEL[status]}
        </span>
      </div>
      <div className="embed-body">{children}</div>
    </section>
  );
}

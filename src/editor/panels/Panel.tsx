import type { ReactNode } from 'react';

interface PanelProps {
  title: string;
  /** One plain sentence under the title saying what this panel is for. */
  lead?: string;
  actions?: ReactNode;
  children: ReactNode;
}

/** Common frame for the left-hand tool panels so they all look and scroll the same way. */
export function Panel({ title, lead, actions, children }: PanelProps) {
  return (
    <div className="panel">
      <header className="panel__head">
        <h2 className="panel__title">{title}</h2>
        {actions}
      </header>
      {lead && <p className="panel__lead">{lead}</p>}
      <div className="panel__body">{children}</div>
    </div>
  );
}

/** A labelled section inside a panel. */
export function PanelSection({ title, children, hint }: { title: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <section className="psec">
      <h3 className="psec__title">{title}</h3>
      {hint && <p className="psec__hint">{hint}</p>}
      {children}
    </section>
  );
}

/** A short message in place of content, always with a next step. */
export function EmptyNote({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="emptynote">
      {icon && <span className="emptynote__icon" aria-hidden="true">{icon}</span>}
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}

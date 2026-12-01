import type { ReactNode } from 'react';

type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

/** Scrollable page column; `management-panel` remains the scroll hook used by native tests. */
export function PageShell({ title, description, actions, label, className = '', children }: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`management-panel page ${className}`.trim()} aria-label={label}>
      {(title || description || actions) && (
        <header className="page-intro">
          <div>
            {title && <h2>{title}</h2>}
            {description && <p>{description}</p>}
          </div>
          {actions && <div className="page-intro-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Card({ title, description, actions, label, className = '', children }: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  label?: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <section className={`card ${className}`.trim()} aria-label={label}>
      {(title || description || actions) && (
        <header className="card-header">
          <div>
            {title && <h3>{title}</h3>}
            {description && <p>{description}</p>}
          </div>
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

/** Titled subgroup inside a card, separated by a hairline. */
export function Group({ title, description, actions, children }: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="group">
      {(title || description || actions) && (
        <div className="group-header">
          <div>
            {title && <h4>{title}</h4>}
            {description && <p>{description}</p>}
          </div>
          {actions && <div className="card-actions">{actions}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

/** Label-above form control. Hints stay outside the label so accessible names do not change. */
export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="field">
      <label>
        <span className="field-label">{label}</span>
        {children}
      </label>
      {hint && <small className="field-hint">{hint}</small>}
    </div>
  );
}

/** Settings row: label on the left, compact control (switch, number, select) on the right. */
export function Row({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="row">
      <label>
        <span className="row-label">{label}</span>
        {children}
      </label>
      {hint && <small className="row-hint">{hint}</small>}
    </div>
  );
}

export function Actions({ children, align = 'start' }: { children: ReactNode; align?: 'start' | 'end' | 'between' }) {
  return <div className={`actions actions-${align}`}>{children}</div>;
}

export function Chip({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`chip chip-${tone}`}>{children}</span>;
}

export function Empty({ title, children }: { title?: ReactNode; children?: ReactNode }) {
  return (
    <div className="empty-note">
      {title && <strong>{title}</strong>}
      {children && <p>{children}</p>}
    </div>
  );
}

export function Disclosure({ summary, className = '', children }: { summary: ReactNode; className?: string; children: ReactNode }) {
  return (
    <details className={`disclosure ${className}`.trim()}>
      <summary>{summary}</summary>
      <div className="disclosure-body">{children}</div>
    </details>
  );
}

export function Meta({ children }: { children: ReactNode }) {
  return <small className="meta">{children}</small>;
}

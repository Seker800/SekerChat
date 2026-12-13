import type { ReactNode } from 'react';
import styles from './WorkspaceDialogs.module.css';

export function DialogFrame({
  children,
  compact,
  title,
  description,
  onClose,
  footer,
  testId,
}: {
  children: ReactNode;
  compact?: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  footer?: ReactNode;
  testId?: string;
}) {
  return (
    <div className={styles.backdrop} role="presentation" onClick={onClose}>
      <div
        className={`${styles.dialog} ${compact ? styles.compact : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
        onClick={(event) => event.stopPropagation()}
      >
        <div className={styles.header}>
          <div className={styles.headerCopy}>
            <h3 className={styles.title}>{title}</h3>
            {description ? <p className={styles.description}>{description}</p> : null}
          </div>
          <button
            className={styles.closeButton}
            type="button"
            onClick={onClose}
            aria-label="关闭"
            title="关闭"
          >
            ×
          </button>
        </div>
        <div className={styles.body}>{children}</div>
        {footer ? <div className={styles.footer}>{footer}</div> : null}
      </div>
    </div>
  );
}

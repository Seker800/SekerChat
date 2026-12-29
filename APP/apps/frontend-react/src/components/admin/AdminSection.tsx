import type { ReactNode } from 'react';
import styles from './AdminPage.module.css';

type AdminSectionProps = {
  title: string;
  description: string;
  layout?: 'data' | 'settings' | 'editor';
  actions?: ReactNode;
  children: ReactNode;
};

export function AdminSection({
  title, description, layout = 'data', actions, children,
}: AdminSectionProps) {
  return (
    <section className={styles.section} data-layout={layout}>
      <header className={styles.sectionHeader}>
        <div>
          <h3 className={styles.sectionTitle}>{title}</h3>
          <p className={styles.sectionCopy}>{description}</p>
        </div>
        {actions}
      </header>
      {children}
    </section>
  );
}

type SaveBarProps = {
  saving: boolean;
  disabled?: boolean;
  onSave: () => void;
  notice: { type: 'success' | 'error'; message: string } | null;
  children?: ReactNode;
};

export function SaveBar({ saving, disabled, onSave, notice, children }: SaveBarProps) {
  return (
    <footer className={styles.saveBar}>
      {children}
      <span role="status" className={notice?.type === 'error' ? styles.errorText : styles.fieldHint}>
        {notice?.message}
      </span>
      <button type="button" className={styles.button} disabled={saving || disabled} onClick={onSave}>
        {saving ? '保存中…' : '保存'}
      </button>
    </footer>
  );
}

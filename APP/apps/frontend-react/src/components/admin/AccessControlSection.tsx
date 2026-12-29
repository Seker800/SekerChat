import { AdminSection, SaveBar } from './AdminSection';
import { useEffect, useState } from 'react';
import { useResolvedAccessToken } from '../../auth/AuthContext';
import { fetchSystemConfig, updateSystemConfig } from '../../lib/system-config-api';
import styles from './AdminPage.module.css';

interface AccessControlSectionProps {
  accessToken?: string;
}

export function AccessControlSection({ accessToken: providedAccessToken }: AccessControlSectionProps = {}) {
  const accessToken = useResolvedAccessToken(providedAccessToken);
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const [whitelist, setWhitelist] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchSystemConfig(accessToken).then((cfg) => {
      if (cancelled) return;
      setRegistrationOpen(cfg.registrationOpen ?? false);
      setWhitelist(cfg.emailWhitelist ?? '');
      setLoaded(true);
    }).catch(() => {
      if (cancelled) return;
      setLoaded(true);
    });
    return () => { cancelled = true; };
  }, [accessToken]);

  async function save() {
    setIsSaving(true);
    setNotice(null);
    try {
      await updateSystemConfig(accessToken, {
        registrationOpen: String(registrationOpen) as any,
        emailWhitelist: whitelist as any,
      });
      setNotice({ type: 'success', message: '已保存' });
    } catch {
      setNotice({ type: 'error', message: '保存失败，请重试' });
    } finally {
      setIsSaving(false);
    }
  }

  function toggleRegistration() {
    setRegistrationOpen((prev) => !prev);
  }

  if (!loaded) return null;

  return (
    <AdminSection
      title="访问控制"
      description="控制新用户注册及允许注册的邮箱范围。"
      layout="settings"
    >
      <div className={styles.inlineField}>
        <label htmlFor="registration-open">开放注册</label>
        <button
          type="button"
          id="registration-open"
          role="switch"
          aria-checked={registrationOpen}
          className={registrationOpen ? styles.toggleOn : styles.toggleOff}
          onClick={toggleRegistration}
        >
          <span className={registrationOpen ? styles.toggleKnobOn : styles.toggleKnobOff} />
        </button>
        <span className={styles.toggleLabel}>{registrationOpen ? '已开启' : '已关闭'}</span>
      </div>

      <div className={styles.inlineFieldTop}>
        <label htmlFor="registration-whitelist">邮箱白名单</label>
        <div className={styles.fieldStack}>
          <textarea
            id="registration-whitelist"
            className={styles.textarea}
            rows={4}
            placeholder="每行一个邮箱，或用逗号分隔&#10;例如：&#10;admin@example.com&#10;user@example.com"
            value={whitelist}
            onChange={(e) => setWhitelist(e.target.value)}
          />
          <p className={styles.fieldHint}>留空不限制；支持逗号和换行。</p>
        </div>
      </div>

      <SaveBar saving={isSaving} onSave={save} notice={notice} />
    </AdminSection>
  );
}

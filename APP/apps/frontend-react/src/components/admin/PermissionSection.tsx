import { AdminSection, SaveBar } from './AdminSection';
import { useEffect, useState } from 'react';
import {
  PERMISSION_GROUPS,
  PERMISSION_LABELS,
  getDefaultRolePermissions,
  type SystemPermission,
  type RolePermissions,
} from '@sekerchat/shared';
import { useResolvedAccessToken } from '../../auth/AuthContext';
import { fetchSystemConfig, updateSystemConfig } from '../../lib/system-config-api';
import styles from './AdminPage.module.css';

const ROLES = ['MEMBER', 'CLI_BOT', 'ADMIN'] as const;
const ROLE_LABELS: Record<string, string> = {
  MEMBER: '成员',
  CLI_BOT: 'Bot',
  ADMIN: '管理员',
};

export function PermissionSection({ accessToken: providedAccessToken }: { accessToken?: string } = {}) {
  const accessToken = useResolvedAccessToken(providedAccessToken);
  const [permissions, setPermissions] = useState<RolePermissions>(getDefaultRolePermissions());
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchSystemConfig(accessToken).then((cfg) => {
      if (cancelled) return;
      setPermissions(cfg.rolePermissions ?? getDefaultRolePermissions());
      setLoaded(true);
    }).catch(() => {
      if (cancelled) return;
      setPermissions(getDefaultRolePermissions());
      setLoaded(true);
    });
    return () => { cancelled = true; };
  }, [accessToken]);

  function togglePermission(role: string, permission: SystemPermission) {
    setPermissions((prev) => {
      const current = prev[role] ?? [];
      return {
        ...prev,
        [role]: current.includes(permission)
          ? current.filter((p) => p !== permission)
          : [...current, permission],
      };
    });
  }

  async function save() {
    setIsSaving(true);
    setNotice(null);
    try {
      await updateSystemConfig(accessToken, { rolePermissions: permissions });
      setNotice({ type: 'success', message: '已保存' });
    } catch {
      setNotice({ type: 'error', message: '保存失败，请重试' });
    } finally {
      setIsSaving(false);
    }
  }

  if (!loaded) return null;

  return (
    <AdminSection
      title="权限矩阵"
      description="按角色分配系统权限。超级管理员拥有全部权限，无需配置。"
      layout="editor"
    >
      <table className={styles.matrix} aria-label="权限矩阵">
        <thead>
          <tr>
            <th scope="col">权限</th>
            {ROLES.map((role) => <th key={role} scope="col">{ROLE_LABELS[role]}</th>)}
          </tr>
        </thead>
        {PERMISSION_GROUPS.map((group) => (
          <tbody key={group.label}>
            <tr><th scope="rowgroup" colSpan={ROLES.length + 1}>{group.label}</th></tr>
            {group.permissions.map((perm) => (
              <tr key={perm}>
                <th scope="row" title={perm}>{PERMISSION_LABELS[perm]}</th>
                {ROLES.map((role) => (
                  <td key={role}>
                    <label>
                      <input
                        type="checkbox"
                        aria-label={ROLE_LABELS[role] + ' · ' + PERMISSION_LABELS[perm]}
                        checked={(permissions[role] ?? []).includes(perm)}
                        onChange={() => togglePermission(role, perm)}
                        disabled={isSaving}
                      />
                    </label>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>

      <SaveBar saving={isSaving} onSave={save} notice={notice} />
    </AdminSection>
  );
}

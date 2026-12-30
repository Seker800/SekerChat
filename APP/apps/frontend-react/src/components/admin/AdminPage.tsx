import {
  IconArrowLeft, IconSettings, IconUsers, IconCalendarTime, IconFolders, IconTable, IconShield,
  IconBan, IconBell, IconListCheck, IconDatabase, IconPuzzle, IconPlug,
} from '@tabler/icons-react';
import { RetryNotice } from '../shared/RetryNotice';
import { useEffect, useMemo, useState } from 'react';
import { Navigate, Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import {
  getDefaultRolePermissions,
  hasSystemPermission,
  type RolePermissions,
} from '@sekerchat/shared';
import { fetchSystemConfig } from '../../lib/system-config-api';
import { AccessControlSection } from './AccessControlSection';
import { ArtifactsAdminSection } from './ArtifactsAdminSection';
import { BanManagementSection } from './BanManagementSection';
import { McpAccessSection } from './McpAccessSection';
import { MessageRetentionSection } from './MessageRetentionSection';
import { PermissionSection } from './PermissionSection';
import { QuietHoursSection } from './QuietHoursSection';
import { UserManagementSection } from './UserManagementSection';
import { WorkStatusSection } from './WorkStatusSection';
import { AttendanceSection } from './AttendanceSection';
import { QqBridgeSection } from '../extensions/qq-bridge/QqBridgeSection';
import styles from './AdminPage.module.css';
import { BROWSER_COOKIE_CREDENTIAL } from '../../lib/api-core';

type Tab =
  | 'quiet-hours'
  | 'work-statuses'
  | 'message-storage'
  | 'access-control'
  | 'permissions'
  | 'mcp'
  | 'extensions'
  | 'users'
  | 'attendance'
  | 'artifacts'
  | 'bans';

type AdminNavItem = {
  key: Tab;
  icon: typeof IconUsers;
  label: string;
  permission: boolean;
};

type AdminNavGroup = {
  label: string;
  items: AdminNavItem[];
};

export function AdminPage() {
  const { currentUser } = useAuth();
  const accessToken = BROWSER_COOKIE_CREDENTIAL;
  const [permissionError, setPermissionError] = useState('');
  const [permissionAttempt, setPermissionAttempt] = useState(0);
  const [rolePermissions, setRolePermissions] = useState<RolePermissions>(
    getDefaultRolePermissions(),
  );
  const [configLoaded, setConfigLoaded] = useState(currentUser.role === 'SUPER_ADMIN');
  const [tab, setTab] = useState<Tab>('users');

  useEffect(() => {
    if (currentUser.role === 'SUPER_ADMIN') {
      setConfigLoaded(true);
      return;
    }

    let cancelled = false;
    setPermissionError('');
    setConfigLoaded(false);
    fetchSystemConfig(accessToken)
      .then((cfg) => {
        if (cancelled) return;
        setRolePermissions(cfg.rolePermissions ?? getDefaultRolePermissions());
        setConfigLoaded(true);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setPermissionError(error instanceof Error ? error.message : '管理权限加载失败');
      });

    return () => {
      cancelled = true;
    };
  }, [accessToken, currentUser.role, permissionAttempt]);

  const canAccessAdmin = hasSystemPermission(
    rolePermissions,
    currentUser.role,
    'access_admin_page',
  );
  const canManageSystemConfig = hasSystemPermission(
    rolePermissions,
    currentUser.role,
    'manage_system_config',
  );
  const canViewUsers = hasSystemPermission(
    rolePermissions,
    currentUser.role,
    'view_user_directory',
  );
  const canManageRoles = hasSystemPermission(
    rolePermissions,
    currentUser.role,
    'manage_user_roles',
  );
  const canViewAttendance = hasSystemPermission(
    rolePermissions,
    currentUser.role,
    'view_presence_logs',
  );
  const canViewArtifacts = hasSystemPermission(
    rolePermissions,
    currentUser.role,
    'view_admin_artifacts',
  );
  const canDeleteArtifacts = hasSystemPermission(
    rolePermissions,
    currentUser.role,
    'manage_artifacts',
  );
  const canManageBans = hasSystemPermission(rolePermissions, currentUser.role, 'manage_bans');

  const navGroups = useMemo<AdminNavGroup[]>(() => {
    const groups: AdminNavGroup[] = [
      {
        label: '运营',
        items: [
          { key: 'users', label: '用户', icon: IconUsers, permission: canViewUsers },
          { key: 'attendance', label: '出勤', icon: IconCalendarTime, permission: canViewAttendance },
          { key: 'artifacts', label: '产出文件', icon: IconFolders, permission: canViewArtifacts },
        ],
      },
      {
        label: '权限',
        items: [
          { key: 'permissions', label: '权限矩阵', icon: IconTable, permission: canManageSystemConfig },
          { key: 'access-control', label: '访问控制', icon: IconShield, permission: canManageSystemConfig },
          { key: 'bans', label: '封禁', icon: IconBan, permission: canManageBans },
        ],
      },
      {
        label: '系统',
        items: [
          { key: 'quiet-hours', label: '通知时段', icon: IconBell, permission: canManageSystemConfig },
          { key: 'work-statuses', label: '工作状态', icon: IconListCheck, permission: canManageSystemConfig },
          { key: 'message-storage', label: '消息与附件', icon: IconDatabase, permission: canManageSystemConfig },
          { key: 'mcp', label: 'MCP 接入', icon: IconPlug, permission: currentUser.role === 'SUPER_ADMIN' },
          { key: 'extensions', label: '扩展', icon: IconPuzzle, permission: canManageSystemConfig },
        ],
      },
    ];

    return groups
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => item.permission),
      }))
      .filter((group) => group.items.length > 0);
  }, [canManageSystemConfig, canViewUsers, canViewAttendance, canViewArtifacts, canManageBans, currentUser.role]);

  const availableTabs = useMemo(
    () => navGroups.flatMap((group) => group.items.map(({ key, label }) => ({ key, label }))),
    [navGroups],
  );

  function renderActiveSection() {
    switch (tab) {
      case 'quiet-hours':
        return <QuietHoursSection />;
      case 'work-statuses':
        return <WorkStatusSection />;
      case 'message-storage':
        return <MessageRetentionSection />;
      case 'access-control':
        return <AccessControlSection />;
      case 'permissions':
        return <PermissionSection />;
      case 'users':
        return <UserManagementSection currentUser={currentUser} canManageRoles={canManageRoles} />;
      case 'artifacts':
        return <ArtifactsAdminSection canDeleteArtifacts={canDeleteArtifacts} />;
      case 'mcp':
        return <McpAccessSection />;
      case 'extensions':
        return <QqBridgeSection />;
      case 'bans':
        return <BanManagementSection />;
      case 'attendance':
        return <AttendanceSection />;
      default:
        return null;
    }
  }

  useEffect(() => {
    if (!availableTabs.some((item) => item.key === tab)) {
      setTab(availableTabs[0]?.key ?? 'quiet-hours');
    }
  }, [availableTabs, tab]);

  if (permissionError) return <main className={styles.adminPage}>
    <RetryNotice message={`管理权限加载失败：${permissionError}`} retryLabel="重试" onRetry={() => setPermissionAttempt((attempt) => attempt + 1)} />
  </main>;

  if (!configLoaded) {
    return <main>正在加载管理权限...</main>;
  }

  if (!canAccessAdmin) {
    return <Navigate to="/groups" replace />;
  }

  return (
    <div className={styles.adminPage}>
      <header className={styles.header}>
        <h2 className={styles.headerTitle}><IconSettings size={19} aria-hidden />管理</h2>
        <Link to="/groups" className={styles.backLink}>
          <IconArrowLeft size={16} aria-hidden />返回频道
        </Link>
      </header>
      <div className={styles.adminBody}>
        <nav className={styles.sidebar} aria-label="管理导航">
          {navGroups.map((group) => (
            <div key={group.label} className={styles.navGroup}>
              <div className={styles.navGroupLabel}>{group.label}</div>
              <div className={styles.navItems}>
                {group.items.map(({ icon: Icon, ...item }) => (
                  <button
                    key={item.key}
                    className={tab === item.key ? styles.navItemActive : styles.navItem}
                    type="button"
                    aria-current={tab === item.key ? 'page' : undefined}
                    onClick={() => setTab(item.key)}
                  >
                    <Icon size={17} stroke={1.7} aria-hidden />
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <main key={tab} className={styles.content}>{renderActiveSection()}</main>
      </div>
    </div>
  );
}

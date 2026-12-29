import { IconDots, IconPlus, IconCheck, IconInbox } from '@tabler/icons-react';
import { UnreadBadge } from './UnreadBadge';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Avatar } from '../shared/Avatar';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';
import { useSecondaryClickGuard } from './useSecondaryClickGuard';
import { DEFAULT_CATEGORY, type ServerRailItem } from './useServerTree';
import styles from './ServerRail.module.css';
import { useTranslation } from 'react-i18next';

interface ServerRailProps {
  toolbar?: React.ReactNode;
  servers: ServerRailItem[];
  archivedServers: ServerRailItem[];
  unjoinedServers?: ServerRailItem[];
  selectedServerId: string;
  accessToken?: string;
  isDMMode: boolean;
  dmUnreadCount: number;
  canCreateServers?: boolean;
  canManageServerSettings?: boolean;
  canHideServer?: boolean;
  onOpenDM: () => void;
  onSelect: (serverId: string) => void;
  onOpenCreateServer: () => void;
  onOpenCategorySettings: (server: ServerRailItem) => void;
  onHideServer?: (server: ServerRailItem) => void;
}

export function ServerRail({
  toolbar,
  servers,
  archivedServers,
  unjoinedServers = [],
  selectedServerId,
  accessToken,
  isDMMode,
  dmUnreadCount,
  canCreateServers = true,
  canManageServerSettings = true,
  canHideServer = false,
  onOpenDM,
  onSelect,
  onOpenCreateServer,
  onOpenCategorySettings,
  onHideServer,
}: ServerRailProps) {
  const { t } = useTranslation();
  const [menuState, setMenuState] = useState<{
    server: ServerRailItem;
    x: number;
    y: number;
  } | null>(null);
  const managementRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const [serverActionsExpanded, setServerActionsExpanded] = useState(false);
  const { markSecondaryClick, shouldSuppressClick } = useSecondaryClickGuard();
  const handleCloseMenu = useCallback(() => {
    setMenuState(null);
  }, []);

  useEffect(() => {
    if (!serverActionsExpanded || menuState) return;
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && !managementRef.current?.contains(event.target)) {
        setServerActionsExpanded(false);
      }
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setServerActionsExpanded(false);
      toggleRef.current?.focus();
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', onEscape);
    };
  }, [serverActionsExpanded, menuState]);

  const hasServerActions = canCreateServers || canManageServerSettings || canHideServer;
  const showManagement = hasServerActions || archivedServers.length > 0 || unjoinedServers.length > 0;
  const menuItems: ContextMenuItem[] = menuState && hasServerActions
    ? [
        {
          key: 'create-server',
          label: t('serverRail.createMenu'),
          disabled: !canCreateServers,
          onSelect: onOpenCreateServer,
        },
        {
          key: 'open-server-settings',
          label: t('serverRail.openSettings'),
          disabled: !canManageServerSettings || menuState.server.isMember === false,
          onSelect: () => onOpenCategorySettings(menuState.server),
        },
        ...(canHideServer &&
        menuState.server.name !== DEFAULT_CATEGORY &&
        !menuState.server.id.startsWith('legacy:')
          ? [
              {
                key: 'hide-server',
                label: t('serverRail.hideServer'),
                danger: true,
                separatorBefore: true,
                onSelect: () => onHideServer?.(menuState.server),
              },
            ]
          : []),
      ]
    : [];

  return (
    <aside className={styles.rail}>
      <div className={styles.brand}>
        <strong>SekerChat</strong>
        <div ref={managementRef}>
          {showManagement && (
            <button
              ref={toggleRef}
              className={styles.actionsToggle}
              type="button"
              data-testid="server-management-toggle"
              aria-controls="server-rail-actions"
              aria-expanded={serverActionsExpanded}
              aria-label={t('serverRail.manageServers')}
              onClick={() => setServerActionsExpanded((expanded) => !expanded)}
              title={t('serverRail.manageServers')}
            >
              <IconDots size={21} aria-hidden />
            </button>
          )}
          {showManagement && serverActionsExpanded ? (
            <div id="server-rail-actions" className={styles.managementPanel} role="group" aria-label={t('serverRail.title')}>
              <button
                className={styles.addButton}
                type="button"
                aria-label={t('serverRail.create')}
                title={canCreateServers ? t('serverRail.create') : t('serverRail.noCreatePermission')}
                disabled={!canCreateServers}
                onClick={() => {
                  setServerActionsExpanded(false);
                  onOpenCreateServer();
                }}
              >
                <IconPlus size={19} aria-hidden />
                {t('serverRail.create')}
              </button>
              {[
                { items: archivedServers, label: t('serverRail.archived') },
                { items: unjoinedServers, label: t('serverRail.unjoined') },
              ].map(({ items, label }) => items.length > 0 ? (
                <div className={styles.managementGroup} key={label}>
                  <div className={styles.railSectionLabel}>{label}</div>
                  {items.map((server) => (
                    <button
                      key={server.id}
                      aria-current={!isDMMode && server.id === selectedServerId ? 'page' : undefined}
                      className={`${styles.button} ${!isDMMode && server.id === selectedServerId ? styles.buttonActive : ''}`}
                      data-testid="server-rail-hidden-item"
                      onMouseDown={(event) => {
                        if (!event.ctrlKey || event.button !== 0) return;
                        event.preventDefault();
                        markSecondaryClick();
                        setMenuState({ server, x: event.clientX, y: event.clientY });
                      }}
                      onClick={(event) => {
                        if (shouldSuppressClick()) {
                          event.preventDefault();
                          event.stopPropagation();
                          return;
                        }
                        setServerActionsExpanded(false);
                        onSelect(server.id);
                      }}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        markSecondaryClick();
                        setMenuState({ server, x: event.clientX, y: event.clientY });
                      }}
                      title={`${server.name} · ${label}`}
                    >
                      <Avatar
                        avatarUrl={server.avatarUrl}
                        name={server.name}
                        size={26}
                        accessToken={accessToken}
                      />
                      <span className={styles.title}>{server.name}</span>
                      {!isDMMode && server.id === selectedServerId && <IconCheck size={16} aria-hidden />}
                    </button>
                  ))}
                </div>
              ) : null)}
            </div>
          ) : null}
        </div>
        {toolbar}
      </div>
      <div className={styles.railMain}>
        <button
          className={`${styles.home} ${isDMMode ? styles.buttonActive : ''}`}
          type="button"
          aria-current={isDMMode ? 'page' : undefined}
          onClick={onOpenDM}
          title={t('navigation.inbox')}
          aria-label={t('navigation.dmInbox')}
        >
          <IconInbox size={20} stroke={2} aria-hidden />
          <span className={styles.title}>{t('navigation.inbox')}</span>
          <UnreadBadge count={dmUnreadCount} className={styles.badge} cap />
        </button>
        {servers.map((server) => (
          <button
            key={server.id}
            aria-current={!isDMMode && server.id === selectedServerId ? 'page' : undefined}
            className={`${styles.button} ${!isDMMode && server.id === selectedServerId ? styles.buttonActive : ''}`}
            data-testid="server-rail-category"
            onMouseDown={(event) => {
              if (!event.ctrlKey || event.button !== 0) {
                return;
              }

              event.preventDefault();
              markSecondaryClick();
              setMenuState({ server, x: event.clientX, y: event.clientY });
            }}
            onClick={(event) => {
              if (shouldSuppressClick()) {
                event.preventDefault();
                event.stopPropagation();
                return;
              }

              onSelect(server.id);
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              markSecondaryClick();
              setMenuState({ server, x: event.clientX, y: event.clientY });
            }}
            title={`${server.name} · ${t('serverRail.unread', { count: server.unreadCount })}`}
          >
            <Avatar
              avatarUrl={server.avatarUrl}
              name={server.name}
              size={32}
              accessToken={accessToken}
            />
            <span className={styles.title}>{server.name}</span>
            <UnreadBadge count={server.unreadCount} className={styles.badge} />
          </button>
        ))}
      </div>

      <ContextMenu
        items={menuItems}
        position={menuState ? { x: menuState.x, y: menuState.y } : null}
        onClose={handleCloseMenu}
      />
    </aside>
  );
}

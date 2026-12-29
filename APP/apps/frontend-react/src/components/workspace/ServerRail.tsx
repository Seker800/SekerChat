import { IconArchive, IconChevronDown, IconDots } from '@tabler/icons-react';
import { UnreadBadge } from './UnreadBadge';
import { useCallback, useRef, useState } from 'react';
import { Avatar } from '../shared/Avatar';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';
import { useSecondaryClickGuard } from './useSecondaryClickGuard';
import { DEFAULT_CATEGORY, type ServerRailItem } from './useServerTree';
import styles from './ServerRail.module.css';
import { useTranslation } from 'react-i18next';

interface ServerRailProps {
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
  const [archiveOpen, setArchiveOpen] = useState(false);
  const railRef = useRef<HTMLDivElement>(null);
  const [serverActionsExpanded, setServerActionsExpanded] = useState(false);
  const { markSecondaryClick, shouldSuppressClick } = useSecondaryClickGuard();
  const handleCloseMenu = useCallback(() => {
    setMenuState(null);
  }, []);

  const menuItems: ContextMenuItem[] = menuState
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
      <button
        className={styles.actionsToggle}
        type="button"
        aria-controls="server-rail-actions"
        aria-expanded={serverActionsExpanded}
        aria-label={
          serverActionsExpanded ? t('serverRail.collapseActions') : t('serverRail.expandActions')
        }
        onClick={() => {
          if (railRef.current) railRef.current.scrollTop = 0;
          setServerActionsExpanded((expanded) => !expanded);
        }}
        title={
          serverActionsExpanded ? t('serverRail.collapseActions') : t('serverRail.expandActions')
        }
      >
        <IconDots size={18} aria-hidden />
      </button>
      <div ref={railRef} className={styles.railMain}>
        {serverActionsExpanded ? (
          <div id="server-rail-actions" className={styles.archiveList}>
            <button
              className={styles.addButton}
              type="button"
              aria-label={t('serverRail.create')}
              title={canCreateServers ? t('serverRail.create') : t('serverRail.noCreatePermission')}
              disabled={!canCreateServers}
              onClick={onOpenCreateServer}
            >
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
              {t('serverRail.create')}
            </button>
            {unjoinedServers.length > 0 ? (
              <>
                <div className={styles.railSectionLabel}>{t('serverRail.unjoined')}</div>
                {unjoinedServers.map((server) => (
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
                      onSelect(server.id);
                    }}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      markSecondaryClick();
                      setMenuState({ server, x: event.clientX, y: event.clientY });
                    }}
                    title={`${server.name} · ${t('serverRail.unjoined')}`}
                  >
                    <Avatar
                      avatarUrl={server.avatarUrl}
                      name={server.name}
                      size={31}
                      accessToken={accessToken}
                    />
                    <span className={styles.title}>{server.name}</span>
                  </button>
                ))}
              </>
            ) : null}
          </div>
        ) : null}
        <button
          className={`${styles.home} ${isDMMode ? styles.buttonActive : ''}`}
          type="button"
          aria-current={isDMMode ? 'page' : undefined}
          onClick={onOpenDM}
          title={t('navigation.inbox')}
          aria-label={t('navigation.dmInbox')}
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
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
            title={`${server.name} · ${t('serverRail.activeChannels', { count: server.activeCount })}`}
          >
            <Avatar
              avatarUrl={server.avatarUrl}
              name={server.name}
              size={31}
              accessToken={accessToken}
            />
            <span className={styles.title}>{server.name}</span>
            {!server.unreadCount && <span className={styles.count}>{server.activeCount}</span>}
            <UnreadBadge count={server.unreadCount} className={styles.badge} />
          </button>
        ))}
        {archivedServers.length > 0 && (
          <>
            <button
              type="button"
              className={styles.archiveToggle}
              data-testid="server-archive-toggle"
              aria-expanded={archiveOpen}
              aria-controls="archived-servers"
              onClick={() => setArchiveOpen(!archiveOpen)}
            >
              <IconArchive size={16} aria-hidden />
              <span>{t('serverRail.archived')}</span>
              <span className={styles.count}>{archivedServers.length}</span>
              <IconChevronDown size={14} aria-hidden />
            </button>
            <div id="archived-servers" hidden={!archiveOpen} className={styles.archiveList}>
              {archiveOpen &&
                archivedServers.map((server) => (
                  <button
                    key={server.id}
                    aria-current={!isDMMode && server.id === selectedServerId ? 'page' : undefined}
                    className={`${styles.button} ${styles.buttonArchived} ${!isDMMode && server.id === selectedServerId ? styles.buttonActive : ''}`}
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
                      onSelect(server.id);
                    }}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      markSecondaryClick();
                      setMenuState({ server, x: event.clientX, y: event.clientY });
                    }}
                    title={`${server.name} · ${t('serverRail.archived')}`}
                  >
                    <Avatar
                      avatarUrl={server.avatarUrl}
                      name={server.name}
                      size={31}
                      accessToken={accessToken}
                    />
                    <span className={styles.title}>{server.name}</span>
                  </button>
                ))}
            </div>
          </>
        )}
      </div>

      <ContextMenu
        items={menuItems}
        position={menuState ? { x: menuState.x, y: menuState.y } : null}
        onClose={handleCloseMenu}
      />
    </aside>
  );
}

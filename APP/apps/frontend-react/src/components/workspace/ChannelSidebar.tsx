import { conversationTime, repeatedChannelNames, sortConversations } from './inbox';
import { useInboxPins } from './useInboxPins';
import { useCallback, useEffect, useMemo, useState, type ComponentType } from 'react';
import {
  IconArchive, IconBan, IconBox, IconCalendarStats, IconChartBar, IconCheck,
  IconChevronRight, IconCircle, IconCloud, IconFlagFilled, IconHourglass,
  IconNews, IconPhoto, IconPlayerPauseFilled, IconPlayerPlayFilled, IconTag,
  IconUsers, IconX, IconPinFilled, IconBellOff,
} from '@tabler/icons-react';
import type { IconProps } from '@tabler/icons-react';
import { useResolvedAccessToken } from '../../auth/AuthContext';
import { apiBaseUrl } from '../../lib/api-core';
import type { GroupResponse } from '../../lib/groups-api';
import type { CurrentUserResponse } from '../../lib/auth-api';
import { updateUserProfile } from '../../lib/auth-api';
import {
  compareWorkStatusPriority,
  getWorkStatusNames,
  normalizeGroupWorkStatus,
} from '../../lib/work-status';
import {
  isPackagingWorkStatus,
  NOTIFICATION_DISABLED_UNTIL_ISO,
  getDefaultRolePermissions,
  hasSystemPermission,
  type RolePermissions,
  type WorkStatusDef,
} from '@sekerchat/shared';
import { formatRelativeTime } from '../../utils/time';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';
import { useSecondaryClickGuard } from './useSecondaryClickGuard';
import { Avatar } from '../shared/Avatar';
import { userDisplayName } from '../../lib/users-api';
import { useWorkspaceStore, type WorkspaceMode } from '../../store/workspace-store';
import {
  DM_SPECIAL_PAGES,
  DM_ALBUM_PAGE_ID,
  DM_ATTENDANCE_PAGE_ID,
  DM_DRIVE_PAGE_ID,
  DM_MONTHLY_REPORT_PAGE_ID,
  DM_SUBSCRIPTION_PAGE_ID,
} from '../../store/dm-special-pages';
import { useAttendanceDock, type AttendanceReminderRequest } from './useAttendanceDock';
import { ChannelSidebarFooter } from './ChannelSidebarFooter';
import styles from './ChannelSidebar.module.css';
import { useTranslation } from 'react-i18next';

const SPECIAL_PAGE_ICONS: Record<string, ComponentType<IconProps>> = {
  [DM_ATTENDANCE_PAGE_ID]: IconCalendarStats,
  [DM_MONTHLY_REPORT_PAGE_ID]: IconChartBar,
  [DM_SUBSCRIPTION_PAGE_ID]: IconNews,
  [DM_ALBUM_PAGE_ID]: IconPhoto,
  [DM_DRIVE_PAGE_ID]: IconCloud,
};

const STATUS_ICONS: Record<string, ComponentType<IconProps>> = {
  初始: IconCircle,
  ing: IconPlayerPlayFilled,
  打包: IconBox,
  暂停: IconPlayerPauseFilled,
  优先: IconFlagFilled,
  阻塞: IconHourglass,
  完成: IconCheck,
  取消: IconBan,
};

interface ChannelSidebarProps {
  mode: WorkspaceMode;
  serverName: string;
  serverOptions: Array<{ id: string; name: string }>;
  groups: GroupResponse[];
  archivedGroups: GroupResponse[];
  selectedSpecialPageId?: string;
  albumHasUpdates?: boolean;
  discoverableGroups?: { id: string; name: string; memberCount: number }[];
  canAccessAllChannels?: boolean;
  selectedGroupId: string;
  currentUser: CurrentUserResponse;
  accessToken?: string;
  onSelectGroup: (groupId: string) => void;
  onShowInServer?: (groupId: string) => void;
  onSelectSpecialPage?: (pageId: string) => void;
  onCloseMobileSidebar: () => void;
  onOpenChannelSettings: (groupId: string) => void;
  onSetWorkStatus: (groupId: string, status: string) => void;
  onMoveGroupToServer: (groupId: string, serverId: string) => void;
  onRequestArchiveGroup: (groupId: string) => void;
  onOpenUserSettings: (initialMode?: 'summary' | 'editDisplayName') => void;
  onChangeUserAvatar?: () => void;
  workStatusDefs?: WorkStatusDef[];
  rolePermissions?: RolePermissions | null;
  currentUserRolePermissions?: RolePermissions | null;
  currentUserIsDnd: boolean;
  onDndChanged?: (isDnd: boolean) => void;
  attendanceReminderRequest?: AttendanceReminderRequest | null;
}

export function ChannelSidebar({
  mode,
  serverName,
  serverOptions,
  groups,
  archivedGroups,
  selectedSpecialPageId = '',
  albumHasUpdates = false,
  discoverableGroups,
  canAccessAllChannels = false,
  selectedGroupId,
  currentUser,
  accessToken,
  onSelectGroup,
  onShowInServer,
  onSelectSpecialPage,
  onCloseMobileSidebar,
  onOpenChannelSettings,
  onSetWorkStatus,
  onMoveGroupToServer,
  onRequestArchiveGroup,
  onOpenUserSettings,
  onChangeUserAvatar,
  workStatusDefs,
  rolePermissions,
  currentUserRolePermissions,
  currentUserIsDnd,
  onDndChanged,
  attendanceReminderRequest,
}: ChannelSidebarProps) {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN';
  const resolvedAccessToken = useResolvedAccessToken(accessToken);
  const attendanceDock = useAttendanceDock({
    accessToken: resolvedAccessToken,
    reminderRequest: attendanceReminderRequest,
  });
  const [menuState, setMenuState] = useState<{ group: GroupResponse; x: number; y: number } | null>(
    null,
  );
  const [archivedExpanded, setArchivedExpanded] = useState(false);
  const [discoverableExpanded, setDiscoverableExpanded] = useState(false);
  const discoverableCount = discoverableGroups?.length ?? 0;

  useEffect(() => {
    if (groups.length === 0 && discoverableCount > 0) {
      setDiscoverableExpanded(true);
    }
  }, [discoverableCount, groups.length]);

  const { markPrimaryPress, markSecondaryClick, shouldSuppressClick } = useSecondaryClickGuard();
  const handleCloseMenu = useCallback(() => setMenuState(null), []);
  const isDMMode = mode === 'dm';
  const rp = currentUserRolePermissions ?? rolePermissions ?? getDefaultRolePermissions();
  const canAccessAdmin = hasSystemPermission(rp, currentUser.role, 'access_admin_page');
  const [optimisticIsDnd, setOptimisticIsDnd] = useState<boolean | null>(null);

  useEffect(() => {
    setOptimisticIsDnd(null);
  }, [currentUserIsDnd]);

  const isDnd = optimisticIsDnd ?? currentUserIsDnd;

  const handleToggleDnd = useCallback(async () => {
    const next = isDnd ? null : NOTIFICATION_DISABLED_UNTIL_ISO;
    setOptimisticIsDnd(!isDnd);
    try {
      await updateUserProfile(resolvedAccessToken, { dndUntil: next });
      onDndChanged?.(next !== null);
    } catch (error) {
      console.error('DnD toggle failed:', error);
      setOptimisticIsDnd(null);
    }
  }, [resolvedAccessToken, isDnd, onDndChanged]);

  const hideDm = useWorkspaceStore((s) => s.hideDm);
  const { pins, togglePin } = useInboxPins(currentUser.id);
  const repeatedNames = useMemo(() => repeatedChannelNames(groups), [groups]);

  const sortedGroups = useMemo(
    () => isDMMode ? sortConversations(groups, pins) :
      [...groups].sort((left, right) => {
        const statusOrder = compareWorkStatusPriority(
          left.workState?.status,
          right.workState?.status,
          workStatusDefs,
        );

        if (statusOrder !== 0) {
          return statusOrder;
        }

        const leftTs = new Date(left.updatedAt).getTime();
        const rightTs = new Date(right.updatedAt).getTime();
        return rightTs - leftTs;
      }),
    [isDMMode, pins, groups, workStatusDefs],
  );

  const sortedArchivedGroups = useMemo(() => {
    const withTs = archivedGroups.map((g) => ({ g, ts: new Date(g.updatedAt).getTime() }));
    withTs.sort((a, b) => b.ts - a.ts);
    return withTs.map(({ g }) => g);
  }, [archivedGroups]);

  const menuItems: ContextMenuItem[] = useMemo(() => {
    if (!menuState) return [];
    if (isDMMode) {
      const { id, isDM } = menuState.group;
      const items: ContextMenuItem[] = [{
        key: 'pin',
        label: t(pins.has(id) ? 'navigation.unpin' : 'navigation.pin'),
        onSelect: () => togglePin(id),
      }];
      if (isDM) {
        items.push({ key: 'hide', label: t('navigation.closeDm'), onSelect: () => hideDm(id) });
      } else if (onShowInServer) {
        items.push({
          key: 'server', label: t('navigation.showInServer'), onSelect: () => onShowInServer(id),
        });
      }
      return items;
    }

    const currentStatus =
      normalizeGroupWorkStatus(menuState.group.workState?.status, workStatusDefs) || '初始';
    const isArchived = !!menuState.group.archivedAt;
    const statusNames = getWorkStatusNames(workStatusDefs);

    const canManageStatus = hasSystemPermission(rp, currentUser.role, 'manage_work_status');
    const canManageCategory = hasSystemPermission(rp, currentUser.role, 'manage_group_settings');
    const canArchive = hasSystemPermission(rp, currentUser.role, 'archive_group');

    const actions: ContextMenuItem[] = [];
    if (canManageCategory) {
      actions.push({
        key: 'open-channel-settings',
        label: t('navigation.openChannelSettings'),
        onSelect: () => onOpenChannelSettings(menuState.group.id),
      });
      actions.push({
        key: 'adjust-category' as const,
        label: t('navigation.adjustCategory'),
        separatorBefore: actions.length > 0,
        onSelect: () => {},
        subItems: serverOptions.map((server) => ({
          key: `set-server-${server.id}`,
          label: server.name,
          disabled: server.id === menuState.group.serverId,
          hint: server.id === menuState.group.serverId ? t('navigation.current') : undefined,
          onSelect: () => onMoveGroupToServer(menuState.group.id, server.id),
        })),
      });
    }

    if (canManageStatus) {
      actions.push({
        key: 'adjust-status' as const,
        label: t('navigation.adjustStatus'),
        hint: currentStatus,
        separatorBefore: actions.length > 0,
        onSelect: () => {},
        subItems: statusNames.map((status) => ({
          key: `set-status-${status}`,
          label: status,
          disabled: status === currentStatus,
          hint: status === currentStatus ? t('navigation.current') : undefined,
          onSelect: () => onSetWorkStatus(menuState.group.id, status),
        })),
      });
    }

    if (canArchive) {
      actions.push({
        key: 'archive-group' as const,
        label: isArchived ? t('navigation.unarchiveChannel') : t('navigation.archiveChannel'),
        danger: !isArchived,
        separatorBefore: actions.length > 0,
        onSelect: () => onRequestArchiveGroup(menuState.group.id),
      });
    }

    return actions;
  }, [
    isDMMode,
    pins, togglePin, hideDm, onShowInServer,
    menuState,
    serverOptions,
    workStatusDefs,
    rp,
    currentUser.role,
    onOpenChannelSettings,
    onSetWorkStatus,
    onMoveGroupToServer,
    onRequestArchiveGroup,
    t,
  ]);

  function openContextMenu(group: GroupResponse, x: number, y: number) {
    markSecondaryClick();
    setMenuState({ group, x, y });
  }

  function handleGroupClick(group: GroupResponse, event: React.MouseEvent) {
    if (shouldSuppressClick()) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    onSelectGroup(group.id);
    onCloseMobileSidebar();
  }

  function handleGroupMouseDown(group: GroupResponse, event: React.MouseEvent) {
    if (event.button !== 0) return;
    if (!event.ctrlKey) {
      markPrimaryPress();
      return;
    }
    event.preventDefault();
    openContextMenu(group, event.clientX, event.clientY);
  }

  function handleGroupContextMenu(group: GroupResponse, event: React.MouseEvent) {
    event.preventDefault();
    openContextMenu(group, event.clientX, event.clientY);
  }

  function getDmPartner(group: GroupResponse) {
    return (
      group.members.find((member) => member.userId !== currentUser.id) ?? group.members[0] ?? null
    );
  }

  function renderWorkStatus(value?: string | null, archived = false, confirmed = false) {
    const status = normalizeGroupWorkStatus(value, workStatusDefs) || '初始';
    const packaged = isPackagingWorkStatus(status, workStatusDefs);
    const kind = packaged ? '打包' : status;
    const Glyph = STATUS_ICONS[kind] ?? IconTag;
    const label = [
      archived && t('serverRail.archived'),
      status === 'ing' ? t('navigation.inProgress') : status,
      confirmed && t('navigation.packaged'),
    ].filter(Boolean).join(' · ');
    return (
      <span
        className={styles.statusIcon}
        data-state={kind}
        role="img"
        aria-label={label}
        title=""
        onMouseEnter={({ currentTarget }) => {
          const top = currentTarget.closest('aside')?.getBoundingClientRect().top ?? 0;
          currentTarget.dataset.below = String(currentTarget.getBoundingClientRect().top - top < 48);
        }}
      >
        <Glyph size={kind === 'ing' || kind === '暂停' || kind === '初始' ? 14 : 17} stroke={2} aria-hidden />
      </span>
    );
  }

  function renderChannel(group: GroupResponse) {
    const selected = selectedGroupId === group.id;
    const partner = group.isDM ? getDmPartner(group) : null;
    const name = partner ? userDisplayName(partner) : group.name;
    const server = group.server?.name || group.category;
    const time = isDMMode ? conversationTime(group) : group.updatedAt;
    const title = group.isDM ? dmPreview(group) : isDMMode ? name + ' · ' + server : name;
    const cover = !isDMMode && !group.isDM ? group.coverImage : null;
    const row = (
      <button
        key={group.id}
        className={styles.channelRow}
        aria-current={selected ? 'page' : undefined}
        title={title}
        data-group-id={group.id}
        onMouseDown={(event) => handleGroupMouseDown(group, event)}
        onClick={(event) => handleGroupClick(group, event)}
        onContextMenu={(event) => handleGroupContextMenu(group, event)}
      >
        {cover && (
          <img
            key={cover.fileId}
            className={styles.channelCover}
            alt=""
            loading="lazy"
            draggable={false}
            src={`${apiBaseUrl}/groups/${group.id}/files/${cover.fileId}/${cover.hasThumbnail ? 'thumbnail' : 'content'}`}
            onError={(event) => { event.currentTarget.hidden = true; }}
          />
        )}
        {group.isDM ? (
          <Avatar avatarUrl={partner?.avatarUrl ?? null} name={name} size={26}
            accessToken={resolvedAccessToken} isOnline={partner?.isOnline ?? false}
            isDnd={partner?.isDnd ?? false} />
        ) : renderWorkStatus(group.workState?.status, Boolean(group.archivedAt), group.artifactConfirmation.isConfirmed)}
        <span className={styles.conversationName}>
          {isDMMode && pins.has(group.id) && <IconPinFilled size={13} aria-label={t('navigation.unpin')} />}
          {!group.isDM && group.artifactConfirmation.isConfirmed && (
            <IconCheck className={styles.confirmed} size={14} stroke={2.5} aria-hidden />
          )}
          <span className={styles.channelLabel}>{name}</span>
          {isDMMode && !group.isDM && repeatedNames.has(name) && <small>· {server}</small>}
          {isDMMode && group.notificationsMuted && <IconBellOff size={13} aria-hidden />}
        </span>
        {group.unreadCount > 0 ? (
          <span className={styles.channelCount} data-unread={group.unreadCount}
            aria-label={t('serverRail.unread', { count: group.unreadCount })}>
            {group.unreadCount}
          </span>
        ) : (
          <time className={styles.groupMetaTime} dateTime={time}>
            {formatRelativeTime(time, language)}
          </time>
        )}
      </button>
    );
    if (!group.isDM) return row;
    return (
      <div className={styles.dmRow} key={group.id}>
        {row}
        <button className={styles.dmCloseButton} type="button"
          aria-label={t('navigation.closeDm')} onClick={() => hideDm(group.id)}>
          <IconX size={15} aria-hidden />
        </button>
      </div>
    );
  }

  function dmPreview(group: GroupResponse): string {
    const msg = group.latestMessage;
    if (!msg?.text) return formatRelativeTime(group.updatedAt, language);
    const prefix = msg.senderId === currentUser.id ? t('navigation.youPrefix') : '';
    const text = msg.text.length > 42 ? msg.text.slice(0, 42) + '...' : msg.text;
    return prefix + text;
  }

  return (
    <aside className={styles.sidebar} data-testid="channel-sidebar" aria-label={isDMMode ? t('navigation.inbox') : serverName}>
      <div className={styles.section}>
        {import.meta.env.MODE === 'cover-preview' && !isDMMode && (
          <div className={styles.coverPreview} role="radiogroup" aria-label="头图布局">
            {[
              ['original', '当前'],
              ['image', 'A 原图'],
              ['center', 'B 居中'],
              ['expand', 'C 展开'],
            ].map(([value, label]) => (
              <label key={value}>
                <input type="radio" name="cover-layout" value={value} defaultChecked={value === 'image'} />
                {label}
              </label>
            ))}
          </div>
        )}
        {isDMMode ? (
          <div className={styles.specialSection}>
            <div className={styles.specialGrid}>
              {DM_SPECIAL_PAGES.map((page) => {
                const SpecialIcon = SPECIAL_PAGE_ICONS[page.id];
                return (
                  <button
                    key={page.id}
                    className={`${styles.specialTile} ${selectedSpecialPageId === page.id ? styles.specialTileActive : ''}`}
                    type="button"
                    onClick={() => {
                      onSelectSpecialPage?.(page.id);
                      onCloseMobileSidebar();
                    }}
                  >
                    <span className={styles.specialIconWrap}>
                      {SpecialIcon ? <SpecialIcon size={19} stroke={1.9} aria-hidden="true" /> : null}
                      {page.id === DM_ALBUM_PAGE_ID && albumHasUpdates ? (
                        <span className={styles.updateDot} aria-label={t('navigation.albumUpdated')} />
                      ) : null}
                    </span>
                    <span className={styles.specialLabel}>{t(page.labelKey)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
        {isDMMode && <div className={styles.sectionTitle}>{t('navigation.conversations')}</div>}
        <div className={styles.groupList} data-testid="category-group-list">
          {sortedGroups.map(renderChannel)}
        </div>
        {!isDMMode && sortedArchivedGroups.length ? (
          <>
            <button
              type="button"
              className={styles.disclosure}
              aria-expanded={archivedExpanded}
              onClick={() => setArchivedExpanded((value) => !value)}
            >
              <span className={styles.statusIcon}><IconArchive size={17} aria-hidden /></span>
              {t('navigation.archived', { count: sortedArchivedGroups.length })}
              <IconChevronRight size={16} aria-hidden />
            </button>
            {archivedExpanded ? (
              <div className={styles.groupList}>
                {sortedArchivedGroups.map(renderChannel)}
              </div>
            ) : null}
          </>
        ) : null}

        {canAccessAllChannels && discoverableGroups && discoverableGroups.length > 0 ? (
          <>
            <button
              type="button"
              className={styles.disclosure}
              aria-expanded={discoverableExpanded}
              onClick={() => setDiscoverableExpanded((value) => !value)}
            >
              <span className={styles.statusIcon}><IconUsers size={17} aria-hidden /></span>
              {t('navigation.notJoined', { count: discoverableGroups.length })}
              <IconChevronRight size={16} aria-hidden />
            </button>
            {discoverableExpanded ? (
              <div className={styles.groupList}>
                {discoverableGroups.map((group) => {
                  const workState =
                    'workState' in group ? (group.workState as { status: string } | null) : null;
                  return (
                    <button
                      key={group.id}
                      className={styles.channelRow}
                      aria-current={selectedGroupId === group.id ? 'page' : undefined}
                      onClick={() => { onSelectGroup(group.id); onCloseMobileSidebar(); }}
                      title={group.name}
                    >
                      {renderWorkStatus(workState?.status)}
                      <span className={styles.channelLabel}>{group.name}</span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </>
        ) : null}
      </div>
      <ChannelSidebarFooter
        accessToken={resolvedAccessToken}
        currentUser={currentUser}
        isDnd={isDnd}
        canAccessAdmin={canAccessAdmin}
        {...attendanceDock}
        onChangeUserAvatar={() => {
          if (onChangeUserAvatar) onChangeUserAvatar();
          else onOpenUserSettings();
        }}
        onOpenDisplayNameSettings={() => onOpenUserSettings('editDisplayName')}
        onToggleDnd={handleToggleDnd}
      />
      <ContextMenu
        items={menuItems}
        position={menuState ? { x: menuState.x, y: menuState.y } : null}
        onClose={handleCloseMenu}
      />
    </aside>
  );
}

import { IconLayoutBottombar, IconUserPlus } from '@tabler/icons-react';
import { type ReactNode, useCallback, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useResolvedAccessToken } from '../../auth/AuthContext';
import { createOrGetDM } from '../../lib/dm-api';
import type { GroupResponse, UserOptionResponse } from '../../lib/groups-api';

import { useWorkspaceStore } from '../../store/workspace-store';

import {
  hasSystemPermission,
  getDefaultRolePermissions,
  type RolePermissions,
} from '@sekerchat/shared';
import { ChannelArtifacts, type ArtifactsPanelModel } from './ChannelArtifacts';
import { ChannelMembers } from './ChannelMembers';
import { userDisplayName } from '../../lib/users-api';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';
import { GroupActivityCalendar } from './GroupActivityCalendar';
import { TaskSection } from './TaskSection';

import styles from './RightSidebar.module.css';
import { useTranslation } from 'react-i18next';

interface RightSidebarProps {
  group: GroupResponse;
  currentUserId: string;
  accessToken?: string;
  notificationControl?: ReactNode;
  onToggle: () => void;
  isOpen: boolean;
  isArtifactDropActive?: boolean;
  onArtifactDropHandled?: () => void;
  artifacts: ArtifactsPanelModel;
  invitableUsers: UserOptionResponse[];
  isInvitableUsersLoading: boolean;
  isInvitableUsersRefreshing?: boolean;
  invitableUsersError?: string | null;
  onRequestInvitableUsers?: () => void;
  onRefreshInvitableUsers?: () => void;
  onOpenMemberProfile: (memberUserId: string) => void;
  onMentionMember: (memberUserId: string) => void;
  onRequestRemoveMember: (memberUserId: string) => void;
  onLeaveGroup?: () => void;
  onJoinGroup?: () => void;
  onInviteByEmail: (email: string) => void;
  onShowNotice?: (tone: 'success' | 'error', text: string) => void;
  rolePermissions?: RolePermissions | null;
  currentUserRole: string;
}

export function RightSidebar({
  group,
  currentUserId,
  accessToken,
  notificationControl,
  onToggle,
  isOpen,
  isArtifactDropActive = false,
  onArtifactDropHandled,
  artifacts,
  invitableUsers,
  isInvitableUsersLoading,
  isInvitableUsersRefreshing = false,
  invitableUsersError = null,
  onRequestInvitableUsers,
  onRefreshInvitableUsers,
  onOpenMemberProfile,
  onMentionMember,
  onRequestRemoveMember,
  onLeaveGroup,
  onJoinGroup,
  onInviteByEmail,
  onShowNotice,
  rolePermissions,
  currentUserRole,
}: RightSidebarProps) {
  const { t } = useTranslation();
  const scrollRef = useRef<HTMLDivElement>(null);
  const resolvedAccessToken = useResolvedAccessToken(accessToken);
  const rp = rolePermissions ?? getDefaultRolePermissions();
  const canManageArtifacts = hasSystemPermission(rp, currentUserRole, 'manage_artifacts');
  // The channel list is a summary with an empty member array; trust its
  // membership flag so the join button never flashes while the detail loads.
  const isMember =
    group.isMember ?? group.members.some((member) => member.userId === currentUserId);
  const canJoinAnyGroup = hasSystemPermission(rp, currentUserRole, 'join_any_group');
  const canViewAllGroups = hasSystemPermission(rp, currentUserRole, 'view_all_groups');
  const [menuState, setMenuState] = useState<{ memberUserId: string; x: number; y: number } | null>(
    null,
  );
  const [inviteAnchor, setInviteAnchor] = useState<{ x: number; y: number } | null>(null);
  const [pendingDmUserId, setPendingDmUserId] = useState('');
  const navigate = useNavigate();
  const setWorkspaceMode = useWorkspaceStore((store) => store.setWorkspaceMode);
  const handleCloseMenu = useCallback(() => setMenuState(null), []);
  const activeMember = menuState
    ? (group.members.find((m) => m.userId === menuState.memberUserId) ?? null)
    : null;

  const mayRemoveMembers =
    isMember && !group.isDM && hasSystemPermission(rp, currentUserRole, 'remove_members');
  const mayManageRoles = hasSystemPermission(rp, currentUserRole, 'manage_user_roles');
  function canRemove(member: GroupResponse['members'][number]) {
    return (
      mayRemoveMembers &&
      member.userId !== currentUserId &&
      (member.role !== 'ADMIN' || mayManageRoles)
    );
  }

  const memberMenuItems: ContextMenuItem[] = activeMember
    ? [
        {
          key: 'profile',
          label: t('rightSidebar.profile'),
          onSelect: () => onOpenMemberProfile(activeMember.userId),
        },
        {
          key: 'mention',
          label: t('rightSidebar.mention'),
          onSelect: () => onMentionMember(activeMember.userId),
        },
        ...(activeMember.userId !== currentUserId
          ? [
              {
                key: 'dm',
                label: t('rightSidebar.dm'),
                onSelect: () => {
                  void startDM(activeMember.userId);
                },
              },
            ]
          : []),
        ...(activeMember.userId === currentUserId
          ? [
              {
                key: 'leave',
                label: t('rightSidebar.leave'),
                danger: true,
                onSelect: () => onLeaveGroup?.(),
              },
            ]
          : [
              {
                key: 'remove',
                label: t('rightSidebar.remove'),
                danger: true,
                disabled: !canRemove(activeMember),
                separatorBefore: true,
                onSelect: () => onRequestRemoveMember(activeMember.userId),
              },
            ]),
      ]
    : [];

  const inviteItems: ContextMenuItem[] = isInvitableUsersLoading
    ? [{ key: 'loading', label: t('rightSidebar.loading'), disabled: true, onSelect: () => {} }]
    : invitableUsersError
      ? [
          {
            key: 'reload',
            label: t('rightSidebar.retryLoad'),
            hint: invitableUsersError,
            onSelect: () => onRefreshInvitableUsers?.(),
          },
        ]
      : invitableUsers.length > 0
        ? invitableUsers.map((user) => ({
            key: `invite-${user.id}`,
            label: userDisplayName(user),
            hint: user.email,
            onSelect: () => onInviteByEmail(user.email),
          }))
        : [
            {
              key: 'empty',
              label: t('rightSidebar.noInvitable'),
              disabled: true,
              onSelect: () => {},
            },
          ];

  async function startDM(memberUserId: string) {
    try {
      setPendingDmUserId(memberUserId);
      const dmGroup = await createOrGetDM(resolvedAccessToken, memberUserId);
      setWorkspaceMode('dm');
      void navigate(`/dm/${dmGroup.id}`);
    } catch (error) {
      onShowNotice?.('error', error instanceof Error ? error.message : t('rightSidebar.dmFailed'));
    } finally {
      setPendingDmUserId('');
    }
  }

  return (
    <>
      {!group.isDM && (
        <button
          className={styles.overviewToggle}
          data-testid="open-info-sidebar-button"
          type="button"
          aria-label={t(isOpen ? 'rightSidebar.collapseOverview' : 'rightSidebar.overview')}
          title={t(isOpen ? 'rightSidebar.collapseOverview' : 'rightSidebar.overview')}
          aria-expanded={isOpen}
          aria-controls="channel-overview"
          onClick={onToggle}
        >
          <IconLayoutBottombar size={18} stroke={1.7} aria-hidden />
          <span>{t('rightSidebar.overviewShort')}</span>
        </button>
      )}
      <div className={styles.endTools}>
        <div className={styles.roster} data-dm={group.isDM} data-testid="members-surface">
          {!isMember &&
          !group.isDM &&
          canJoinAnyGroup &&
          (!group.archivedAt || currentUserRole === 'SUPER_ADMIN') ? (
            <button
              className={styles.joinBtn}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onJoinGroup?.();
              }}
            >
              {t('rightSidebar.join')}
            </button>
          ) : null}

          <div ref={scrollRef} className={styles.content} aria-label={t('rightSidebar.members')}>
            <ChannelMembers
              key={group.id}
              scrollRef={scrollRef}
              members={group.members}
              currentUserId={currentUserId}
              accessToken={resolvedAccessToken}
              canRemove={canRemove}
              pendingDmUserId={pendingDmUserId}
              onMenu={setMenuState}
              onStartDM={startDM}
              onLeaveGroup={onLeaveGroup}
              onRequestRemoveMember={onRequestRemoveMember}
            />
          </div>
          {!group.isDM && isMember && hasSystemPermission(rp, currentUserRole, 'invite_members') ? (
            <button
              className={styles.invite}
              data-testid="invite-members-button"
              type="button"
              onClick={(e) => {
                onRequestInvitableUsers?.();
                const rect = e.currentTarget.getBoundingClientRect();
                setInviteAnchor({ x: rect.right, y: rect.bottom });
              }}
              title={
                isInvitableUsersRefreshing
                  ? t('rightSidebar.inviteRefreshing')
                  : t('rightSidebar.invite')
              }
            >
              <span>{isInvitableUsersRefreshing ? '…' : <IconUserPlus size={17} aria-hidden />}</span>
              {t('rightSidebar.inviteShort')}
            </button>
          ) : null}
        </div>
        {notificationControl}
      </div>
      {!group.isDM ? (
        <>
          <div className={styles.overview} id="channel-overview" hidden={!isOpen}>
            {currentUserRole === 'SUPER_ADMIN' && isMember ? (
              <TaskSection
                key={JSON.stringify([group.id, currentUserId])}
                isActive={isOpen}
                group={group}
                accessToken={resolvedAccessToken}
                currentUserId={currentUserId}
              />
            ) : null}

            <ChannelArtifacts
              key={group.id}
              groupId={group.id}
              accessToken={resolvedAccessToken}
              artifacts={artifacts}
              canContribute={isMember && !group.archivedAt}
              canManageArtifacts={canManageArtifacts}
              isArtifactDropActive={isArtifactDropActive}
              onArtifactDropHandled={onArtifactDropHandled}
            />
            {isMember || canViewAllGroups ? (
              <GroupActivityCalendar
                groupId={group.id}
                accessToken={resolvedAccessToken}
                isActive={isOpen}
              />
            ) : null}
          </div>
        </>
      ) : null}
      <ContextMenu
        items={memberMenuItems}
        position={menuState ? { x: menuState.x, y: menuState.y } : null}
        onClose={handleCloseMenu}
      />
      <ContextMenu
        items={inviteItems}
        position={inviteAnchor}
        onClose={() => setInviteAnchor(null)}
      />
    </>
  );
}

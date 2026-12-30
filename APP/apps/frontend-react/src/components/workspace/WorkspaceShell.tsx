import { IconLayoutSidebar, IconMoon, IconSun, IconMessagePlus, IconPlus, IconX } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useWorkspaceFlag } from './useWorkspacePreferences';
import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { isSoundBlocked, subscribeSoundBlocked } from '../../utils/sound';
import { useAuth } from '../../auth/AuthContext';
import { BROWSER_COOKIE_CREDENTIAL } from '../../lib/api-core';
import { fetchSystemConfig, type SystemConfig } from '../../lib/system-config-api';
import { setGroupCover, uploadUserAvatar, type GroupResponse } from '../../lib/groups-api';
import { resetOwnCheckInTodayForDev } from '../../lib/attendance-api';
import { ServerRail } from './ServerRail';
import { ChannelSidebar } from './ChannelSidebar';
import type { AttendanceReminderRequest } from './useAttendanceDock';
import { MessagePane } from './MessagePane';
import { GroupMuteButton } from './GroupMuteButton';
import { Composer } from './Composer';
import { RightSidebar } from './RightSidebar';
import { StartDMDialog } from './StartDMDialog';
import { WorkspaceDialogs } from './WorkspaceDialogs';
import { DmAttendancePage } from './DmAttendancePage';
import { DmAttendanceMonthlyReport } from './DmAttendanceMonthlyReport';
import { DmSubscriptionPage } from './DmSubscriptionPage';
import { DmAlbumPage } from './album/DmAlbumPage';
import { DrivePage } from './drive/DrivePage';
import { LazyAvatarCropDialog } from '../shared/LazyAvatarCropDialog';
import { useWorkspaceShellModel } from './useWorkspaceShellModel';
import {
  DM_ATTENDANCE_ROUTE,
  useWorkspaceStore,
  type WorkspaceMode,
} from '../../store/workspace-store';
import { getDmSpecialPage } from '../../store/dm-special-pages';
import { useAlbumUpdateStatus } from '../../hooks/useAlbumUpdateStatus';
import {
  getDefaultRolePermissions,
  hasSystemPermission,
  isPackagingWorkStatus,
} from '@sekerchat/shared';
import { useWorkspaceFileDrop } from './useWorkspaceFileDrop';
import { useWorkspaceRealtimeController } from './useWorkspaceRealtimeController';
import { useWorkspaceSelectionRecovery } from './useWorkspaceSelectionRecovery';
import styles from './WorkspaceShell.module.css';
import appearance from './WorkspaceAppearance.module.css';

interface WorkspaceShellProps {
  mode?: WorkspaceMode;
}

function WorkspaceHeading({ model }: { model: ReturnType<typeof useWorkspaceShellModel> }) {
  const { channelName, channelMeta } = model.header;
  const showDetails = !model.isDmSpecialPage && model.selectedGroup?.isDM;
  return (
    <div className={styles.headerTitle}>
      <div className={styles.channelName} title={showDetails ? channelName : channelMeta}>
        {channelName}
      </div>
      {showDetails && <div className={styles.channelMeta}>{channelMeta}</div>}
    </div>
  );
}

function messageReadingState(model: ReturnType<typeof useWorkspaceShellModel>) {
  // Realtime updates the list count even while the channel detail is still loading.
  const group = model.groups.find((item) => item.id === model.selectedGroupId);
  return {
    unreadCount: group?.unreadCount ?? 0,
    readSuspended:
      !group ||
      !model.isSelectedGroupMember ||
      model.messagesQuery.isFetching ||
      (model.isNarrowViewport && model.isMobileSidebarOpen),
  };
}

function workspacePermissions(role: string, config?: SystemConfig) {
  const rolePermissions = config ? config.rolePermissions ?? getDefaultRolePermissions() : {};
  const canCreateGroup = hasSystemPermission(rolePermissions, role, 'create_group');
  const canManageGroupSettings = hasSystemPermission(
    rolePermissions,
    role,
    'manage_group_settings',
  );
  const canCreateServer = canCreateGroup && canManageGroupSettings;
  const canViewArchive = hasSystemPermission(rolePermissions, role, 'view_archived_channels');
  const isSubscriptionAdmin = role === 'ADMIN' || role === 'SUPER_ADMIN';
  const canManageSubscriptions =
    isSubscriptionAdmin &&
    hasSystemPermission(rolePermissions, role, 'manage_subscription_posts');
  const canManageAlbum = hasSystemPermission(rolePermissions, role, 'manage_album');
  return { rolePermissions, canCreateGroup, canManageGroupSettings, canCreateServer,
    canViewArchive, canManageSubscriptions, canManageAlbum };
}

function NavigationTools({ model, inInbox, canCreateGroup, light, toggleLight }: {
  model: ReturnType<typeof useWorkspaceShellModel>;
  inInbox: boolean;
  canCreateGroup: boolean;
  light: boolean;
  toggleLight: () => void;
}) {
  const { t } = useTranslation();
  const create = inInbox ? t('navigation.newDm') : t('navigation.newChannel');
  const theme = t(light ? 'serverRail.dark' : 'serverRail.light');
  return (
    <>
      <button type="button" aria-label={theme} title={theme} onClick={toggleLight}>
        {light ? <IconMoon size={19} /> : <IconSun size={20} />}
      </button>
      {(inInbox || canCreateGroup) && (
        <button type="button" title={create} aria-label={create}
          onClick={inInbox ? model.onStartNewDM : model.onCreateNewChannel}>
          {inInbox ? <IconMessagePlus size={20} /> : <IconPlus size={22} />}
        </button>
      )}
      {model.isNarrowViewport && model.isMobileSidebarOpen && (
        <button type="button" data-testid="sidebar-close-button" aria-label={t('common.close')}
          onClick={model.closeMobileSidebar}>
          <IconX size={19} />
        </button>
      )}
    </>
  );
}

function canSetGroupCover(isSuperAdmin: boolean, group: GroupResponse | null | undefined) {
  return isSuperAdmin && !!group && !group.isDM;
}

function isGroupArchived(group: GroupResponse | null | undefined) {
  return Boolean(group?.archivedAt || group?.server?.archivedAt || group?.categoryArchivedAt);
}

export function WorkspaceShell({ mode = 'server' }: WorkspaceShellProps) {
  const { t } = useTranslation();
  const [light, toggleLight] = useWorkspaceFlag('light');
  const [overviewOpen, toggleOverview] = useWorkspaceFlag('overview');
  const { currentUser, logout } = useAuth();
  const accessToken = BROWSER_COOKIE_CREDENTIAL;
  const queryClient = useQueryClient();
  const currentUserMentionTargets = useMemo(
    () =>
      [
        currentUser.displayName?.trim() ?? '',
        currentUser.email.trim(),
        currentUser.email.split('@')[0]?.trim() ?? '',
      ].filter(Boolean),
    [currentUser.displayName, currentUser.email],
  );
  const systemConfigQuery = useQuery({
    queryKey: ['system-config'],
    queryFn: () => fetchSystemConfig(accessToken),
    staleTime: 30 * 1000,
    enabled: true,
  });
  const { rolePermissions, canCreateGroup, canManageGroupSettings, canCreateServer,
    canViewArchive, canManageSubscriptions, canManageAlbum } =
    workspacePermissions(currentUser.role, systemConfigQuery.data);
  const model = useWorkspaceShellModel({
    accessToken,
    currentUser,
    mode,
    rolePermissions,
    chatAttachmentMaxMB: systemConfigQuery.data?.chatAttachmentMaxMB,
  });
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const coverMutation = useMutation({
    mutationFn: ({ groupId, messageId }: { groupId: string; messageId: string }) =>
      setGroupCover(accessToken, groupId, messageId),
    onSuccess: (updated) => {
      queryClient.setQueryData<GroupResponse[]>(['groups'], (groups) =>
        groups?.map((group) => group.id === updated.id
          ? { ...group, coverImage: updated.coverImage }
          : group),
      );
      queryClient.setQueryData<GroupResponse>(['group', updated.id], updated);
      model.showInfoNotice(t('messages.groupCoverSet'));
    },
    onError: (error) => model.showErrorNotice(error.message),
  });
  // The route owns the chat type. Only the sidebar follows the inbox origin.
  const inInbox = mode === 'dm' || params.get('from') === 'inbox';
  const setWorkspaceMode = useWorkspaceStore((store) => store.setWorkspaceMode);
  const resetTodayCheckInMutation = useMutation({
    mutationFn: () => resetOwnCheckInTodayForDev(accessToken),
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['attendance', 'me', 'checkin', 'today'] }),
        queryClient.invalidateQueries({ queryKey: ['attendance', 'me', 'checkin-panel'] }),
        queryClient.invalidateQueries({ queryKey: ['attendance', 'me', 'panel'] }),
      ]);
      model.showInfoNotice(
        result.deletedCount > 0 ? '已清除今日打卡记录。' : '今日没有可清除的打卡记录。',
      );
    },
    onError: (error) => {
      model.showErrorNotice(error instanceof Error ? error.message : '清除今日打卡记录失败。');
    },
  });

  const soundBlocked = useSyncExternalStore(subscribeSoundBlocked, isSoundBlocked);
  const { isDnd, setDndOverride } = useWorkspaceRealtimeController({
    currentUser,
    groups: model.notificationGroups,
    groupsReady: model.notificationGroupsReady,
    selectedGroupId: model.selectedGroupId,
    refreshGroupList: model.refreshGroupList,
  });
  const albumUpdateStatusQuery = useAlbumUpdateStatus(accessToken, inInbox);
  const [userAvatarFile, setUserAvatarFile] = useState<File | null>(null);
  const [attendanceReminderRequest, setAttendanceReminderRequest] =
    useState<AttendanceReminderRequest | null>(null);
  const selectedGroupArchived = isGroupArchived(model.selectedGroup);
  const canCompose = model.isSelectedGroupMember && !selectedGroupArchived;
  const userAvatarInputRef = useRef<HTMLInputElement | null>(null);
  const { isFileDragActive, clearFileDragState, handleMessageDrop, handleMessageDragOver } =
    useWorkspaceFileDrop(
      model.composer.onPickAttachments,
      !model.isDmSpecialPage && canCompose,
    );

  const handleUserAvatarCropSave = useCallback(
    async (blob: Blob) => {
      setUserAvatarFile(null);
      try {
        await uploadUserAvatar(accessToken, blob);
        window.location.reload();
      } catch (error) {
        model.showErrorNotice(error instanceof Error ? error.message : '头像上传失败。');
      }
    },
    [accessToken, model],
  );

  const handleTriggerCheckoutReminder = useCallback(() => {
    if (!import.meta.env.DEV) {
      return;
    }

    setAttendanceReminderRequest((current) => ({
      kind: 'checkout',
      nonce: (current?.nonce ?? 0) + 1,
    }));
  }, []);

  const artifactAction = useMemo(
    () => ({
      isEnabled:
        !selectedGroupArchived &&
        Boolean(model.isSelectedGroupMember || model.isSuperAdmin) &&
        isPackagingWorkStatus(
          model.workState?.status ?? model.selectedGroup?.workState?.status,
          systemConfigQuery.data?.workStatusDefs,
        ),
      isLocked: model.artifacts.isLocked,
      addedFileIds: model.artifacts.sourceFileIds,
      pendingFileIds: model.artifacts.pendingSourceFileIds,
      onAdd: model.artifacts.onAddFromMessage,
    }),
    [
      selectedGroupArchived,
      model.isSelectedGroupMember,
      model.isSuperAdmin,
      model.workState?.status,
      model.selectedGroup?.workState?.status,
      systemConfigQuery.data?.workStatusDefs,
      model.artifacts.isLocked,
      model.artifacts.sourceFileIds,
      model.artifacts.pendingSourceFileIds,
      model.artifacts.onAddFromMessage,
    ],
  );

  const hasSelectedGroup = Boolean(model.selectedGroup);
  const canManageFileShare = useCallback(
    () => canCompose && hasSelectedGroup,
    [canCompose, hasSelectedGroup],
  );

  const setReplyToMessageId = model.setReplyToMessageId;
  const handleReplyToMessage = useCallback(
    (messageId: string) => {
      const current = useWorkspaceStore.getState().replyToMessageId;
      setReplyToMessageId(current === messageId ? '' : messageId);
    },
    [setReplyToMessageId],
  );

  const refetchMessages = model.messagesQuery.refetch;
  const handleRetryLoadMessages = useCallback(() => {
    void refetchMessages();
  }, [refetchMessages]);

  const devHeaderControls = import.meta.env.DEV ? (
    <div className={styles.localDevControls}>
      <div className={styles.localDevBadge} data-testid="local-dev-badge">
        本地开发环境
      </div>
      <button
        type="button"
        className={styles.localDevActionButton}
        onClick={() => resetTodayCheckInMutation.mutate()}
        disabled={resetTodayCheckInMutation.isPending}
      >
        {resetTodayCheckInMutation.isPending ? '清理中' : '清除今日打卡'}
      </button>
      <button
        type="button"
        className={styles.localDevActionButton}
        onClick={handleTriggerCheckoutReminder}
      >
        触发签退提醒
      </button>
    </div>
  ) : null;

  const showServerEmptyState =
    mode === 'server' &&
    !model.isServerGroupsLoading &&
    !model.groups.length &&
    !model.selectedGroupId;
  const showDmEmptyState =
    mode === 'dm' && !model.isDmSpecialPage && !model.isLoading && !model.groups.length;
  const showInitialServerLoadingState =
    mode === 'server' && model.isServerGroupsLoading && !model.groups.length;
  const recoveryGroup =
    mode !== 'server'
      ? null
      : (model.serverGroups[0] ?? model.activeGroups[0] ?? model.groups[0] ?? null);
  const {
    isRecoveringRequestedSelection: shouldRecoverInvalidRequestedSelection,
    isRecoveringServerSelection: shouldRecoverMissingServerSelection,
  } = useWorkspaceSelectionRecovery({
    mode,
    isLoading: model.isLoading,
    isServerGroupsLoading: model.isServerGroupsLoading,
    isSelectedGroupFetching: model.selectedGroupQuery.isFetching,
    isDmSpecialPage: model.isDmSpecialPage,
    groups: model.groups,
    requestedGroupId: model.requestedGroupId,
    selectedGroupId: model.selectedGroupId,
    selectedGroup: model.selectedGroup,
    recoveryGroup,
    navigateToGroup: model.navigateToGroup,
  });

  if (model.loadError) {
    return (
      <section className={styles.empty} data-testid="groups-workspace">
        <div data-testid="groups-load-error-state">
          <p>{model.loadError.source === 'servers' ? '群组加载失败' : '私聊加载失败'}</p>
          <p>{model.loadError.message}</p>
          <button onClick={model.retryLoadError}>重试</button>
        </div>
      </section>
    );
  }

  if (shouldRecoverMissingServerSelection) {
    return <div className={styles.empty}>正在恢复当前 server...</div>;
  }

  if (shouldRecoverInvalidRequestedSelection) {
    return (
      <div className={styles.empty}>
        {mode === 'dm' ? '正在恢复当前私聊...' : '正在恢复当前会话...'}
      </div>
    );
  }

  if (
    mode === 'server' &&
    !model.isServerGroupsLoading &&
    !model.selectedGroupQuery.isFetching &&
    model.groups.length > 0 &&
    !model.selectedGroup
  ) {
    return <div className={styles.empty}>无法加载当前 server。</div>;
  }

  const sidebarToggle = model.isNarrowViewport ? (
    <button className={styles.headerToggle} data-testid="sidebar-toggle-button"
      aria-label={t('navigation.channels')} title={t('navigation.channels')}
      onClick={model.openMobileSidebar} type="button">
      <IconLayoutSidebar size={21} aria-hidden />
    </button>
  ) : null;

  return (
    <section
      className={styles.shell}
      data-theme={light ? 'light' : 'dark'}
      data-testid="groups-workspace"
    >
      <div
        className={`${styles.navigation} ${appearance.surface}`}
        data-open={model.isMobileSidebarOpen}
        data-testid="groups-sidebar"
      >
        <ServerRail
          toolbar={<NavigationTools inInbox={inInbox} model={model} canCreateGroup={canCreateGroup} light={light} toggleLight={toggleLight} />}
          servers={model.serverRailItems}
          archivedServers={canViewArchive ? model.archivedServerRailItems : []}
          unjoinedServers={model.unjoinedServerRailItems}
          selectedServerId={model.selectedServerId}
          accessToken={accessToken}
          isDMMode={inInbox}
          dmUnreadCount={model.inbox.unread}
          canCreateServers={canCreateServer}
          canManageServerSettings={canManageGroupSettings}
          canHideServer={model.isSuperAdmin}
          onOpenDM={() => {
            setWorkspaceMode('dm');
            void navigate(DM_ATTENDANCE_ROUTE);
          }}
          onSelect={(serverId) => {
            void model.openServer(serverId);
          }}
          onOpenCreateServer={model.openServerCreateDialog}
          onOpenCategorySettings={model.openServerSettingsDialog}
          onHideServer={model.requestHideServer}
        />
        <ChannelSidebar
          key={currentUser.id}
          mode={inInbox ? 'dm' : 'server'}
          serverName={model.selectedServerName}
          serverOptions={model.serverOptions}
          groups={inInbox ? model.inbox.conversations : model.serverGroups}
          archivedGroups={canViewArchive ? model.archivedServerGroups : []}
          selectedGroupId={model.selectedGroupId}
          selectedSpecialPageId={model.isDmSpecialPage ? model.selectedGroupId : ''}
          albumHasUpdates={albumUpdateStatusQuery.data?.hasUpdates ?? false}
          currentUser={currentUser}
          onSelectGroup={(groupId) => {
            if (!inInbox) return model.navigateToGroup(groupId);
            const target = model.inbox.conversations.find(group => group.id === groupId);
            if (!target) return;
            setReplyToMessageId('');
            void navigate(target.isDM ? `/dm/${groupId}` : `/groups/${groupId}?from=inbox`);
          }}
          onShowInServer={(id) => {
            setReplyToMessageId('');
            void navigate(`/groups/${id}`);
          }}
          onSelectSpecialPage={(pageId) => {
            const page = getDmSpecialPage(pageId);
            if (!page) return;
            void navigate(page.route);
            model.closeMobileSidebar();
          }}
          onCloseMobileSidebar={model.closeMobileSidebar}
          onOpenChannelSettings={model.openChannelSettings}
          onSetWorkStatus={model.onSetWorkStatus}
          onMoveGroupToServer={model.onMoveGroupToServer}
          discoverableGroups={model.discoverableGroups}
          canAccessAllChannels={!inInbox && model.hasFullAccess}
          onRequestArchiveGroup={model.requestArchiveGroup}
          onOpenUserSettings={model.openUserSettings}
          onChangeUserAvatar={() => userAvatarInputRef.current?.click()}
          workStatusDefs={systemConfigQuery.data?.workStatusDefs}
          rolePermissions={rolePermissions}
          currentUserRolePermissions={rolePermissions}
          currentUserIsDnd={isDnd}
          onDndChanged={setDndOverride}
          attendanceReminderRequest={attendanceReminderRequest}
        />
      </div>
      <button
        className={`${styles.sidebarBackdrop} ${model.isMobileSidebarOpen ? styles.sidebarBackdropVisible : ''}`}
        data-testid="sidebar-backdrop"
        aria-label="关闭工作区侧栏"
        onClick={model.closeMobileSidebar}
        type="button"
      />
      <div className={`${styles.mainColumn} ${appearance.surface}`}>
        {model.isDmSpecialPage ? (
          <header className={styles.inboxHeader}>
            {sidebarToggle}
            <WorkspaceHeading model={model} />
            {model.isDmAttendancePage ? devHeaderControls : null}
          </header>
        ) : sidebarToggle && (showServerEmptyState || showDmEmptyState || showInitialServerLoadingState) ? (
          <header className={styles.header}>{sidebarToggle}</header>
        ) : null}
        {showServerEmptyState ? (
          <section className={styles.emptyMain}>
            <h2>欢迎使用 SekerChat</h2>
            <p>
              {canCreateServer
                ? '你还没有加入任何 server，创建一个吧。'
                : '你还没有加入任何 server，且当前角色没有创建权限。'}
            </p>
            <button
              className={styles.createFirstButton}
              onClick={model.openServerCreateDialog}
              disabled={!canCreateServer}
            >
              {canCreateServer ? '创建第一个 Server' : '暂无创建 Server 权限'}
            </button>
          </section>
        ) : showInitialServerLoadingState ? (
          <section className={styles.emptyMain}>
            <h2>正在加载 server 列表</h2>
            <p>频道栏和消息栏会在数据返回后自动补齐。</p>
          </section>
        ) : showDmEmptyState ? (
          <section className={styles.emptyMain}>
            <h2>还没有私聊会话</h2>
            <p>
              {model.isDMCandidatesLoading
                ? '正在加载可私聊的用户...'
                : model.dmCandidatesCount > 0
                  ? '系统里已有其他用户，先发起一个私聊吧。'
                  : '系统中暂无其他可私聊用户，请等待其他用户注册或管理员邀请。'}
            </p>
            <button
              className={styles.createFirstButton}
              onClick={model.onStartNewDM}
              disabled={model.isDMCandidatesLoading || model.dmCandidatesCount === 0}
            >
              {model.dmCandidatesCount > 0 ? '新建私聊' : '暂无可私聊用户'}
            </button>
          </section>
        ) : model.isDmAttendancePage || model.isDmMonthlyReportPage ? (
          <>
            {model.isDmAttendancePage ? (
              <DmAttendancePage accessToken={accessToken} />
            ) : (
              <section
                className={`${styles.terminalBoard} ${styles.attendancePage}`}
                data-testid="dm-attendance-monthly-page"
              >
                <DmAttendanceMonthlyReport accessToken={accessToken} />
              </section>
            )}
          </>
        ) : model.isDmAlbumPage ? (
          <>
            <DmAlbumPage
              accessToken={accessToken}
              canManage={canManageAlbum}
              canUpload
              viewerId={currentUser.id}
            />
          </>
        ) : model.isDmDrivePage ? (
          <>
            <DrivePage accessToken={accessToken} />
          </>
        ) : model.isDmSubscriptionPage ? (
          <>
            <DmSubscriptionPage
              accessToken={accessToken}
              canManage={canManageSubscriptions}
              attachmentMaxMB={systemConfigQuery.data?.subscriptionAttachmentMaxMB}
            />
          </>
        ) : (
          <>
            <header className={styles.chatHeader}>
              {sidebarToggle}
              <WorkspaceHeading model={model} />
              {model.selectedGroup ? (
                <RightSidebar
                  group={model.selectedGroup}
                  currentUserId={currentUser.id}
                  notificationControl={!model.selectedGroup.isDM && model.isSelectedGroupMember ? (
                    <GroupMuteButton
                      key={model.selectedGroupId}
                      group={model.selectedGroup}
                      onError={model.showErrorNotice}
                    />
                  ) : null}
                  onToggle={toggleOverview}
                  isOpen={overviewOpen}
                  isArtifactDropActive={isFileDragActive}
                  onArtifactDropHandled={clearFileDragState}
                  artifacts={model.artifacts}
                  onOpenMemberProfile={model.openMemberProfile}
                  onMentionMember={model.mentionMember}
                  invitableUsers={model.invitableUsers}
                  isInvitableUsersLoading={model.isInvitableUsersLoading}
                  isInvitableUsersRefreshing={model.isInvitableUsersRefreshing}
                  invitableUsersError={model.invitableUsersError}
                  onRequestInvitableUsers={model.requestInvitableUsers}
                  onRefreshInvitableUsers={model.refreshInvitableUsers}
                  onRequestRemoveMember={model.requestRemoveMember}
                  onLeaveGroup={model.requestLeaveGroup}
                  onJoinGroup={model.onJoinCurrentGroup}
                  onInviteByEmail={model.manage.onInviteByEmail}
                  onShowNotice={(tone, text) => {
                    if (tone === 'success') model.showCopiedNotice(text);
                    else if (tone === 'error') model.showErrorNotice(text);
                    else model.showInfoNotice(text);
                  }}
                  rolePermissions={rolePermissions}
                  currentUserRole={currentUser.role}
                />
              ) : null}
              {devHeaderControls}
            </header>
            <div
              className={styles.chatContent}
              onDragOver={handleMessageDragOver}
              onDrop={handleMessageDrop}
              data-testid="message-drop-zone"
            >
              {isFileDragActive ? <div className={styles.dragOverlay}>拖拽到消息栏发送附件</div> : null}
              <MessagePane
                key={model.selectedGroupId}
                {...messageReadingState(model)}
                activeGroupId={model.selectedGroupId}
                artifactAction={artifactAction}
                messages={model.messages}
                currentUserId={currentUser.id}
                groupMembers={model.selectedGroup?.members}
                currentUserMentionTargets={currentUserMentionTargets}
                canManageFileShare={canManageFileShare}
                isLoadingMessages={
                  model.messagesQuery.isLoading ||
                  (model.messagesQuery.isFetching && model.messages.length === 0)
                }
                onRetryLoad={handleRetryLoadMessages}
                messageLoadError={
                  model.messagesQuery.error instanceof Error
                    ? `消息加载失败：${model.messagesQuery.error.message}`
                    : null
                }
                onVisibleLatestMessage={model.onVisibleLatestMessage}
                onLoadOlderMessages={model.loadOlderMessages}
                hasMoreOlderMessages={model.hasMoreOlderMessages}
                isLoadingOlderMessages={model.isLoadingOlderMessages}
                onReply={handleReplyToMessage}
                onUnsupportedAction={model.showInfoNotice}
                onCopyMessage={model.showCopiedNotice}
                onEditMessage={model.onEditMessage}
                onRevokeMessage={model.onRevokeMessage}
                onSetGroupCover={
                  canSetGroupCover(model.isSuperAdmin, model.selectedGroup) && !coverMutation.isPending
                    ? (messageId) => coverMutation.mutate({ groupId: model.selectedGroupId, messageId })
                    : undefined
                }
                pendingUploads={model.pendingUploads}
                onClearPendingError={model.clearPendingError}
                onRetryPendingUpload={model.retryPendingUpload}
                onRetryPendingMessage={model.retryFailedMessage}
              />
              {canCompose ? (
                <Composer {...model.composer} />
              ) : (
                <div className={styles.readOnlyBar} data-testid="channel-readonly-bar">
                  <span>
                    {selectedGroupArchived
                      ? '该频道已归档，只读。'
                      : '你尚未加入该频道，加入后可参与讨论。'}
                  </span>
                  {!model.isSelectedGroupMember && model.canJoinAnyGroup &&
                  (!selectedGroupArchived || currentUser.role === 'SUPER_ADMIN') ? (
                    <button
                      type="button"
                      onClick={model.onJoinCurrentGroup}
                      disabled={model.isJoiningGroup}
                    >
                      {model.isJoiningGroup ? '加入中…' : '加入频道'}
                    </button>
                  ) : null}
                </div>
              )}
            </div>
          </>
        )}
      </div>
      <WorkspaceDialogs
        group={model.selectedGroup}
        currentUser={currentUser}
        manage={model.manage}
        channelDialog={{ ...model.channelDialog, isOpen: canManageGroupSettings && model.channelDialog.isOpen }}
        serverDialog={{
          ...model.serverDialog,
          isOpen: model.serverDialog.isOpen &&
            (model.serverDialog.mode === 'create' ? canCreateServer : canManageGroupSettings),
        }}
        memberDialog={model.memberDialog}
        confirmDialog={model.confirmDialog}
        userSettingsDialog={model.userSettingsDialog}
        createChannelDialog={model.createChannelDialog}
        isSuperAdmin={model.isSuperAdmin}
        onArchiveServer={model.onArchiveServer}
        onServerAvatarUploaded={() => {
          void model.refreshServerList();
          void model.selectedGroupQuery.refetch();
        }}
        onUserProfileUpdated={() => {
          window.location.reload();
        }}
        onLogout={logout}
        onShowNotice={(tone, text) => {
          if (tone === 'success') model.showCopiedNotice(text);
          else if (tone === 'error') model.showErrorNotice(text);
          else model.showInfoNotice(text);
        }}
      />
      <input
        ref={userAvatarInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0] ?? null;
          if (file) setUserAvatarFile(file);
          if (userAvatarInputRef.current) userAvatarInputRef.current.value = '';
        }}
      />
      {userAvatarFile ? (
        <LazyAvatarCropDialog
          file={userAvatarFile}
          onSave={handleUserAvatarCropSave}
          onCancel={() => setUserAvatarFile(null)}
        />
      ) : null}
      <StartDMDialog
        users={model.startDMDialog.users}
        currentUserId={currentUser.id}
        isOpen={model.startDMDialog.isOpen}
        isLoading={model.startDMDialog.isLoading}
        onClose={model.startDMDialog.onClose}
        onDMStarted={model.startDMDialog.onDMStarted}
        onError={model.startDMDialog.onError}
      />
      {model.notice ? (
        <div className={`${styles.notice} ${styles[`notice${model.notice.tone}`]}`}>
          {model.notice.text}
        </div>
      ) : soundBlocked && !isDnd ? (
        <div role="status" className={`${appearance.surface} ${styles.notice} ${styles.soundNotice}`}>
          {t('messages.enableSound')}
        </div>
      ) : null}
    </section>
  );
}

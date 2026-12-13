import { DialogFrame } from './DialogFrame';
import { WorkspaceServerDialog, type ServerDialogState } from './WorkspaceServerDialog';
import { useResolvedAccessToken } from '../../auth/AuthContext';
import type { CurrentUserResponse } from '../../lib/auth-api';
import type { GroupMemberResponse, GroupResponse } from '../../lib/groups-api';
import type { GroupWorkStatus } from '../../lib/ops-api';

import { Avatar } from '../shared/Avatar';
import { LazyAvatarCropDialog } from '../shared/LazyAvatarCropDialog';
import { useUserSettingsDialogController } from './useUserSettingsDialogController';
import styles from './WorkspaceDialogs.module.css';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '../../i18n/LanguageProvider';

interface ChannelDialogModel {
  isOpen: boolean;
  onClose: () => void;
}

interface ManagePanelModel {
  canManageGroup: boolean;
  groupCategoryDirty: boolean;
  groupNameDirty: boolean;
  isInviting: boolean;
  isSavingGroup: boolean;
  isSavingWorkState: boolean;
  manageServerId: string;
  manageName: string;
  manageReason: string;
  manageStatus: GroupWorkStatus;
  workStateDirty: boolean;
  onArchiveToggle: () => void;
  onInviteByEmail: (email: string) => void;
  onManageServerChange: (value: string) => void;
  serverOptions: Array<{ id: string; name: string }>;
  onManageNameChange: (value: string) => void;
  onManageReasonChange: (value: string) => void;
  onManageStatusChange: (value: GroupWorkStatus) => void;
  onSaveGroup: () => void;
  onSaveWorkState: () => void;
  onRemoveMember: (memberUserId: string) => void;
}

interface MemberDialogState {
  isOpen: boolean;
  member: GroupMemberResponse | null;
  canRemove: boolean;
  canDM: boolean;
  onClose: () => void;
  onMention: () => void;
  onRemove: () => void;
  onStartDM: () => void;
}

interface ConfirmDialogState {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  isDanger?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

interface UserSettingsDialogState {
  isOpen: boolean;
  initialMode?: 'summary' | 'editDisplayName';
  onClose: () => void;
}

interface CreateChannelDialogState {
  isOpen: boolean;
  channelName: string;
  serverName: string;
  isSubmitting: boolean;
  onClose: () => void;
  onChannelNameChange: (value: string) => void;
  onSubmit: () => void;
}

interface WorkspaceDialogsProps {
  group?: GroupResponse | null;
  currentUserId: string;
  accessToken?: string;
  currentUser: CurrentUserResponse;
  manage: ManagePanelModel;
  channelDialog: ChannelDialogModel;
  serverDialog: ServerDialogState;
  memberDialog: MemberDialogState;
  confirmDialog: ConfirmDialogState;
  userSettingsDialog: UserSettingsDialogState;
  createChannelDialog: CreateChannelDialogState;
  isSuperAdmin?: boolean;
  onArchiveServer?: (serverId: string) => void;
  onServerAvatarUploaded?: () => void;
  onUserProfileUpdated?: () => void;
  onShowNotice?: (tone: 'success' | 'error', text: string) => void;
  onLogout?: () => void;
}

const joinedDate = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

function formatJoinedAt(value: string): string {
  return joinedDate.format(new Date(value));
}

function formatActiveMinutes(value: number | null, language: 'zh-CN' | 'en'): string {
  if (value === null) return '--';
  const hours = Math.floor(value / 60);
  const minutes = value % 60;
  return language === 'en'
    ? `${hours}h ${String(minutes).padStart(2, '0')}m`
    : `${hours}小时${String(minutes).padStart(2, '0')}分`;
}

export function WorkspaceDialogs({
  group,
  currentUserId,
  accessToken,
  currentUser,
  manage,
  channelDialog,
  serverDialog,
  memberDialog,
  confirmDialog,
  userSettingsDialog,
  createChannelDialog,
  isSuperAdmin = false,
  onArchiveServer,
  onServerAvatarUploaded,
  onUserProfileUpdated,
  onShowNotice,
  onLogout,
}: WorkspaceDialogsProps) {
  const { t } = useTranslation();
  const { language, setLanguage } = useLanguage();
  const resolvedAccessToken = useResolvedAccessToken(accessToken);
  const userSettings = useUserSettingsDialogController({
    accessToken: resolvedAccessToken,
    currentUser,
    dialog: {
      isOpen: userSettingsDialog.isOpen,
      initialMode: userSettingsDialog.initialMode ?? 'summary',
    },
    onProfileUpdated: onUserProfileUpdated,
    onShowNotice,
  });
  const {
    avatarFileRef: userAvatarFileRef,
    cropFile: userCropFile,
    setCropFile: setUserCropFile,
    displayName: userDisplayName,
    setDisplayName: setUserDisplayName,
    isEditingDisplayName,
    setIsEditingDisplayName,
    isSavingDisplayName,
    activityStats: ownActivityStats,
    activityError: ownActivityError,
    currentPassword,
    setCurrentPassword,
    newPassword,
    setNewPassword,
    confirmPassword,
    setConfirmPassword,
    passwordNotice,
    isChangingPassword,
    changePassword: handleChangePassword,
    saveAvatar: handleUserCropSave,
    saveDisplayName: handleSaveDisplayName,
  } = userSettings;

  return (
    <>
      {channelDialog.isOpen ? (
        <DialogFrame
          title={`频道设置 · ${group?.name ?? ''}`}
          description="所有设置独立保存，修改后点击对应的保存按钮。"
          onClose={channelDialog.onClose}
          testId="channel-settings-dialog"
        >
          <div className={styles.sectionFlat}>
            <h4 className={styles.sectionTitle}>频道名称</h4>
            <div className={styles.inlineField}>
              <input
                value={manage.manageName}
                disabled={!manage.canManageGroup}
                data-testid="rename-group-field"
                onChange={(event) => manage.onManageNameChange(event.target.value)}
              />
              <button
                className={styles.button}
                type="button"
                disabled={!manage.canManageGroup || !manage.groupNameDirty || manage.isSavingGroup}
                onClick={manage.onSaveGroup}
              >
                {manage.isSavingGroup ? '保存中...' : '保存'}
              </button>
            </div>
          </div>
          <div className={styles.sectionFlat}>
            <h4 className={styles.sectionTitle}>所属分类</h4>
            <div className={styles.inlineField}>
              <select
                value={manage.manageServerId}
                disabled={!manage.canManageGroup}
                data-testid="rename-category-field"
                onChange={(event) => manage.onManageServerChange(event.target.value)}
              >
                {manage.serverOptions.map((server) => (
                  <option key={server.id} value={server.id}>
                    {server.name}
                  </option>
                ))}
              </select>
              <button
                className={styles.button}
                type="button"
                disabled={
                  !manage.canManageGroup || !manage.groupCategoryDirty || manage.isSavingGroup
                }
                onClick={manage.onSaveGroup}
              >
                {manage.isSavingGroup ? '保存中...' : '保存'}
              </button>
            </div>
          </div>
          <div className={styles.sectionFlat}>
            <h4 className={styles.sectionTitle}>工作状态</h4>
            <div className={styles.field}>
              <label htmlFor="group-work-state-field">状态</label>
              <input
                id="group-work-state-field"
                data-testid="group-work-state-field"
                value={manage.manageStatus}
                disabled={!manage.canManageGroup}
                onChange={(event) => manage.onManageStatusChange(event.target.value)}
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="group-work-state-reason-field">原因</label>
              <textarea
                id="group-work-state-reason-field"
                data-testid="group-work-state-reason-field"
                value={manage.manageReason}
                disabled={!manage.canManageGroup}
                rows={3}
                onChange={(event) => manage.onManageReasonChange(event.target.value)}
              />
            </div>
            <div className={styles.footerActions}>
              <button
                className={styles.button}
                type="button"
                disabled={
                  !manage.canManageGroup || !manage.workStateDirty || manage.isSavingWorkState
                }
                onClick={manage.onSaveWorkState}
              >
                {manage.isSavingWorkState ? '保存中...' : '保存频道设置'}
              </button>
            </div>
          </div>
        </DialogFrame>
      ) : null}

      {serverDialog.isOpen && (
        <WorkspaceServerDialog
          key={serverDialog.currentServerId}
          serverDialog={serverDialog}
          accessToken={resolvedAccessToken}
          avatarUrl={group?.serverAvatarUrl}
          isArchived={Boolean(group?.categoryArchivedAt)}
          isSuperAdmin={isSuperAdmin}
          onArchiveServer={onArchiveServer}
          onServerAvatarUploaded={onServerAvatarUploaded}
          onShowNotice={onShowNotice}
        />
      )}

      {createChannelDialog.isOpen ? (
        <DialogFrame
          compact
          title={`在「${createChannelDialog.serverName}」中新建频道`}
          description="在当前 server 下创建一个新的协作频道。"
          onClose={createChannelDialog.onClose}
          testId="create-channel-dialog"
          footer={
            <>
              <button
                className={`${styles.button} ${styles.buttonGhost}`}
                type="button"
                onClick={createChannelDialog.onClose}
              >
                取消
              </button>
              <div className={styles.footerActions}>
                <button
                  className={styles.button}
                  type="button"
                  disabled={createChannelDialog.isSubmitting}
                  onClick={createChannelDialog.onSubmit}
                >
                  {createChannelDialog.isSubmitting ? '创建中...' : '创建频道'}
                </button>
              </div>
            </>
          }
        >
          <div className={styles.section}>
            <div className={styles.field}>
              <label>频道名称</label>
              <input
                value={createChannelDialog.channelName}
                autoFocus
                placeholder="例如：需求讨论"
                onChange={(event) => createChannelDialog.onChannelNameChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') createChannelDialog.onSubmit();
                }}
              />
            </div>
          </div>
        </DialogFrame>
      ) : null}

      {memberDialog.isOpen && memberDialog.member ? (
        <DialogFrame
          compact
          title="成员资料"
          description="成员资料和管理动作从信息栏独立出来，右键可以直接到这里。"
          onClose={memberDialog.onClose}
          testId="member-profile-dialog"
          footer={
            <>
              <button
                className={`${styles.button} ${styles.buttonGhost}`}
                type="button"
                onClick={memberDialog.onClose}
              >
                关闭
              </button>
              <div className={styles.footerActions}>
                <button
                  className={`${styles.button} ${styles.buttonGhost}`}
                  type="button"
                  onClick={memberDialog.onMention}
                >
                  @ 提及
                </button>
                {memberDialog.canDM ? (
                  <button
                    className={`${styles.button} ${styles.buttonGhost}`}
                    type="button"
                    onClick={memberDialog.onStartDM}
                  >
                    私聊
                  </button>
                ) : null}
                {memberDialog.canRemove ? (
                  <button
                    className={`${styles.button} ${styles.buttonDanger}`}
                    type="button"
                    onClick={memberDialog.onRemove}
                  >
                    移出频道
                  </button>
                ) : null}
              </div>
            </>
          }
        >
          <div className={styles.memberCard}>
            <div className={styles.memberHeader}>
              <div className={styles.memberAvatar}>
                <Avatar
                  avatarUrl={memberDialog.member.avatarUrl}
                  name={memberDialog.member.displayName || memberDialog.member.email}
                  size={48}
                  accessToken={resolvedAccessToken}
                />
              </div>
              <div className={styles.memberMeta}>
                <strong>{memberDialog.member.displayName || memberDialog.member.email}</strong>
                <span>{memberDialog.member.email}</span>
                <span>{memberDialog.member.role === 'ADMIN' ? '管理员' : '成员'}</span>
              </div>
            </div>
            <div className={styles.field}>
              <label>加入时间</label>
              <div className={styles.readonlyValue}>
                {formatJoinedAt(memberDialog.member.joinedAt)}
              </div>
            </div>
          </div>
        </DialogFrame>
      ) : null}

      {confirmDialog.isOpen ? (
        <DialogFrame
          compact
          title={confirmDialog.title}
          description={confirmDialog.description}
          onClose={confirmDialog.onClose}
          testId="confirm-dialog"
          footer={
            <>
              <button
                className={`${styles.button} ${styles.buttonGhost}`}
                type="button"
                onClick={confirmDialog.onClose}
              >
                取消
              </button>
              <div className={styles.footerActions}>
                <button
                  className={`${styles.button} ${confirmDialog.isDanger ? styles.buttonDanger : ''}`}
                  type="button"
                  onClick={confirmDialog.onConfirm}
                >
                  {confirmDialog.confirmLabel}
                </button>
              </div>
            </>
          }
        >
          <div className={styles.section}>
            <p className={styles.sectionCopy}>
              危险操作会继续保留确认层，避免把真正执行直接塞进右键菜单。
            </p>
            {confirmDialog.isDanger ? (
              <p className={styles.dangerNote}>确认后会立即生效。</p>
            ) : null}
          </div>
        </DialogFrame>
      ) : null}

      {userSettingsDialog.isOpen ? (
        <DialogFrame
          title={t('account.title')}
          description=""
          onClose={userSettingsDialog.onClose}
          testId="user-settings-dialog"
        >
          <div className={styles.userAccountPanel}>
            <section className={styles.accountSummary}>
              <button
                className={styles.accountAvatarButton}
                type="button"
                data-tooltip={t('account.clickToChangeAvatar')}
                aria-label={t('account.changeAvatar')}
                onClick={() => userAvatarFileRef.current?.click()}
              >
                <Avatar
                  avatarUrl={currentUser.avatarUrl}
                  name={currentUser.displayName || currentUser.email}
                  size={68}
                  accessToken={resolvedAccessToken}
                />
                <span className={styles.tooltipBubble}>{t('account.clickToChangeAvatar')}</span>
              </button>
              <input
                ref={userAvatarFileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className={styles.fileInput}
                onChange={(event) => {
                  const file = event.target.files?.[0] ?? null;
                  if (file) setUserCropFile(file);
                  if (userAvatarFileRef.current) userAvatarFileRef.current.value = '';
                }}
              />

              <div className={styles.accountIdentity}>
                {isEditingDisplayName ? (
                  <form
                    className={styles.displayNameEditor}
                    onSubmit={(event) => {
                      event.preventDefault();
                      void handleSaveDisplayName();
                    }}
                  >
                    <input
                      value={userDisplayName}
                      autoFocus
                      placeholder={t('account.displayNamePlaceholder')}
                      disabled={isSavingDisplayName}
                      onChange={(event) => setUserDisplayName(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                          setUserDisplayName(currentUser.displayName || '');
                          setIsEditingDisplayName(false);
                        }
                      }}
                    />
                    <button
                      className={styles.textAction}
                      type="submit"
                      disabled={isSavingDisplayName}
                    >
                      {isSavingDisplayName ? t('common.saving') : t('common.save')}
                    </button>
                  </form>
                ) : (
                  <button
                    className={styles.displayNameButton}
                    type="button"
                    data-tooltip={t('account.changeDisplayName')}
                    onClick={() => setIsEditingDisplayName(true)}
                  >
                    <span className={styles.displayNameText}>
                      {currentUser.displayName || currentUser.email}
                    </span>
                    <span className={styles.tooltipBubble}>{t('account.changeDisplayName')}</span>
                  </button>
                )}
                <span
                  className={styles.accountId}
                  data-tooltip={t('account.changeDisplayNameHint')}
                >
                  <span className={styles.accountIdText}>{currentUser.email}</span>
                  <span className={styles.tooltipBubble}>{t('account.changeDisplayNameHint')}</span>
                </span>
              </div>

              <button className={styles.logoutLink} type="button" onClick={onLogout}>
                {t('common.logout')}
              </button>
            </section>

            <section className={styles.languageSection}>
              <label className={styles.field}>
                <span>{t('language.label')}</span>
                <select
                  value={language}
                  onChange={(event) => setLanguage(event.target.value as 'zh-CN' | 'en')}
                >
                  <option value="zh-CN">{t('language.chinese')}</option>
                  <option value="en">{t('language.english')}</option>
                </select>
              </label>
            </section>

            <section className={styles.passwordSection} aria-labelledby="change-password-title">
              <div>
                <h4 id="change-password-title">{t('account.passwordTitle')}</h4>
                <p>{t('account.passwordDescription')}</p>
              </div>
              <form
                className={styles.passwordForm}
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleChangePassword();
                }}
              >
                <div className={styles.passwordFields}>
                  <label className={styles.field}>
                    <span>{t('account.currentPassword')}</span>
                    <input
                      type="password"
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(event) => setCurrentPassword(event.target.value)}
                      required
                    />
                  </label>
                  <label className={styles.field}>
                    <span>{t('account.newPassword')}</span>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                      required
                      minLength={8}
                    />
                  </label>
                  <label className={styles.field}>
                    <span>{t('account.confirmPassword')}</span>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      required
                      minLength={8}
                    />
                  </label>
                </div>
                <div className={styles.passwordFooter}>
                  <span>{t('account.passwordHint')}</span>
                  <button className={styles.button} type="submit" disabled={isChangingPassword}>
                    {isChangingPassword
                      ? t('account.changingPassword')
                      : t('account.changePassword')}
                  </button>
                </div>
                {passwordNotice ? (
                  <p
                    className={
                      passwordNotice.tone === 'error' ? styles.dangerNote : styles.successNote
                    }
                  >
                    {passwordNotice.text}
                  </p>
                ) : null}
              </form>
            </section>

            <section className={styles.compactActivity} aria-label={t('account.activityTitle')}>
              <div className={styles.compactActivityTitle}>{t('account.activityTitle')}</div>
              {ownActivityError ? (
                <p className={styles.dangerNote}>{ownActivityError}</p>
              ) : (
                <dl className={styles.activityList}>
                  <div>
                    <dt>{t('account.todayActivity')}</dt>
                    <dd>
                      {formatActiveMinutes(ownActivityStats?.dayWorkedMinutes ?? null, language)}
                    </dd>
                  </div>
                  <div>
                    <dt>{t('account.previousDayActivity')}</dt>
                    <dd>
                      {formatActiveMinutes(
                        ownActivityStats?.previousDayWorkedMinutes ?? null,
                        language,
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>{t('account.weekAverageActivity')}</dt>
                    <dd>
                      {formatActiveMinutes(
                        ownActivityStats?.weekAverageDailyWorkedMinutes ?? null,
                        language,
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>{t('account.monthAverageActivity')}</dt>
                    <dd>
                      {formatActiveMinutes(
                        ownActivityStats?.monthAverageDailyWorkedMinutes ?? null,
                        language,
                      )}
                    </dd>
                  </div>
                </dl>
              )}
            </section>
          </div>
        </DialogFrame>
      ) : null}

      {userCropFile ? (
        <LazyAvatarCropDialog
          file={userCropFile}
          onSave={handleUserCropSave}
          onCancel={() => setUserCropFile(null)}
        />
      ) : null}
    </>
  );
}

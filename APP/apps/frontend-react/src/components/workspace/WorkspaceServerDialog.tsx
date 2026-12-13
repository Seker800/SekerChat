import { useRef, useState } from 'react';
import {
  deleteServerAvatar,
  uploadServerAvatar,
  type ManageableCategoryResponse,
} from '../../lib/groups-api';
import { Avatar } from '../shared/Avatar';
import { LazyAvatarCropDialog } from '../shared/LazyAvatarCropDialog';
import { DialogFrame } from './DialogFrame';
import { ServerIconPickerDialog } from './ServerIconPickerDialog';
import styles from './WorkspaceDialogs.module.css';

export interface ServerDialogState {
  mode: 'create' | 'settings';
  isOpen: boolean;
  currentServerId: string;
  currentServerName: string;
  categoryStats: ManageableCategoryResponse | null;
  createServerName: string;
  createChannelName: string;
  renameServerName: string;
  isSubmitting: boolean;
  onClose: () => void;
  onCreateServerNameChange: (value: string) => void;
  onCreateChannelNameChange: (value: string) => void;
  onRenameServerNameChange: (value: string) => void;
  onSubmitCreate: () => void;
  onSubmitRename: () => void;
}

interface Props {
  serverDialog: ServerDialogState;
  accessToken: string;
  avatarUrl?: string | null;
  isArchived: boolean;
  isSuperAdmin: boolean;
  onArchiveServer?: (serverId: string) => void;
  onServerAvatarUploaded?: () => void;
  onShowNotice?: (tone: 'success' | 'error', text: string) => void;
}

export function WorkspaceServerDialog({
  serverDialog,
  accessToken,
  avatarUrl,
  isArchived,
  isSuperAdmin,
  onArchiveServer,
  onServerAvatarUploaded,
  onShowNotice,
}: Props) {
  const serverAvatarFileRef = useRef<HTMLInputElement | null>(null);
  const [serverCropFile, setServerCropFile] = useState<File | null>(null);
  const [isServerIconPickerOpen, setIsServerIconPickerOpen] = useState(false);
  const [isSavingServerIcon, setIsSavingServerIcon] = useState(false);
  const [isDeletingServerIcon, setIsDeletingServerIcon] = useState(false);
  const [isEditingServerName, setIsEditingServerName] = useState(false);
  const handleServerCropSave = async (blob: Blob) => {
    setServerCropFile(null);
    try {
      await uploadServerAvatar(accessToken, serverDialog.currentServerId, blob);
      onServerAvatarUploaded?.();
      onShowNotice?.('success', 'Server 头像已更新。');
    } catch (e) {
      onShowNotice?.('error', e instanceof Error ? e.message : 'Server 头像上传失败。');
    }
  };

  const handleServerIconSave = async (blob: Blob) => {
    setIsSavingServerIcon(true);
    try {
      await uploadServerAvatar(accessToken, serverDialog.currentServerId, blob);
      setIsServerIconPickerOpen(false);
      onServerAvatarUploaded?.();
      onShowNotice?.('success', 'Server 图标已更新。');
    } catch (e) {
      onShowNotice?.('error', e instanceof Error ? e.message : 'Server 图标保存失败。');
    } finally {
      setIsSavingServerIcon(false);
    }
  };

  const handleDeleteServerIcon = async () => {
    setIsDeletingServerIcon(true);
    try {
      await deleteServerAvatar(accessToken, serverDialog.currentServerId);
      onServerAvatarUploaded?.();
      onShowNotice?.('success', 'Server 图标已删除。');
    } catch (e) {
      onShowNotice?.('error', e instanceof Error ? e.message : 'Server 图标删除失败。');
    } finally {
      setIsDeletingServerIcon(false);
    }
  };

  return (
    <>
      <DialogFrame
        title={serverDialog.mode === 'create' ? '新建 Server' : serverDialog.currentServerName}
        description={
          serverDialog.mode === 'create'
            ? undefined
            : `${serverDialog.categoryStats?.activeGroupCount ?? 0} 个活跃频道 · ${serverDialog.categoryStats?.archivedGroupCount ?? 0} 个归档`
        }
        onClose={() => {
          setIsEditingServerName(false);
          serverDialog.onClose();
        }}
        testId="server-settings-dialog"
        footer={
          serverDialog.mode === 'create' ? (
            <>
              <button
                className={`${styles.button} ${styles.buttonGhost}`}
                type="button"
                onClick={serverDialog.onClose}
              >
                取消
              </button>
              <div className={styles.footerActions}>
                <button
                  className={styles.button}
                  type="button"
                  disabled={serverDialog.isSubmitting}
                  onClick={serverDialog.onSubmitCreate}
                >
                  {serverDialog.isSubmitting ? '创建中...' : '创建 Server'}
                </button>
              </div>
            </>
          ) : null
        }
      >
        {serverDialog.mode === 'create' ? (
          <div className={styles.section}>
            <div className={styles.field}>
              <label>Server 名称</label>
              <input
                value={serverDialog.createServerName}
                placeholder="例如：研发"
                onChange={(event) => serverDialog.onCreateServerNameChange(event.target.value)}
              />
            </div>
            <div className={styles.field}>
              <label>首个频道名称</label>
              <input
                value={serverDialog.createChannelName}
                placeholder="例如：需求讨论"
                onChange={(event) => serverDialog.onCreateChannelNameChange(event.target.value)}
              />
            </div>
          </div>
        ) : (
          <div className={styles.serverPreview}>
            <div className={styles.accountSummary}>
              <button
                className={styles.accountAvatarButton}
                type="button"
                title="点击更换图标"
                aria-label="更换 Server 图标"
                onClick={() => setIsServerIconPickerOpen(true)}
              >
                <Avatar
                  avatarUrl={avatarUrl ?? null}
                  name={serverDialog.currentServerName}
                  size={68}
                  accessToken={accessToken}
                />
              </button>
              <input
                ref={serverAvatarFileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className={styles.fileInput}
                onChange={(event) => {
                  const file = event.target.files?.[0] ?? null;
                  if (file) setServerCropFile(file);
                  if (serverAvatarFileRef.current) serverAvatarFileRef.current.value = '';
                }}
              />

              <div className={styles.accountIdentity}>
                {isEditingServerName ? (
                  <form
                    className={styles.displayNameEditor}
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (
                        serverDialog.renameServerName.trim() &&
                        serverDialog.renameServerName !== serverDialog.currentServerName
                      ) {
                        serverDialog.onSubmitRename();
                      }
                      setIsEditingServerName(false);
                    }}
                  >
                    <input
                      value={serverDialog.renameServerName}
                      autoFocus
                      placeholder="Server 名称"
                      disabled={serverDialog.isSubmitting}
                      onChange={(event) =>
                        serverDialog.onRenameServerNameChange(event.target.value)
                      }
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                          serverDialog.onRenameServerNameChange(serverDialog.currentServerName);
                          setIsEditingServerName(false);
                        }
                      }}
                    />
                    <button
                      className={styles.textAction}
                      type="submit"
                      disabled={serverDialog.isSubmitting}
                    >
                      保存
                    </button>
                  </form>
                ) : (
                  <button
                    className={styles.displayNameButton}
                    type="button"
                    onClick={() => {
                      serverDialog.onRenameServerNameChange(serverDialog.currentServerName);
                      setIsEditingServerName(true);
                    }}
                  >
                    <span className={styles.displayNameText}>{serverDialog.currentServerName}</span>
                  </button>
                )}
                <div className={styles.serverIconActions}>
                  <button
                    className={styles.textAction}
                    type="button"
                    onClick={() => serverAvatarFileRef.current?.click()}
                  >
                    上传头像
                  </button>
                  {avatarUrl ? (
                    <>
                      <span className={styles.actionSep}>·</span>
                      <button
                        className={styles.textAction}
                        type="button"
                        disabled={isDeletingServerIcon}
                        onClick={handleDeleteServerIcon}
                      >
                        {isDeletingServerIcon ? '删除中...' : '移除'}
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
            </div>

            <div className={styles.divider} />

            <div className={styles.statsGrid}>
              <div className={styles.statItem}>
                <span className={styles.statValue}>
                  {serverDialog.categoryStats?.activeGroupCount ?? 0}
                </span>
                <span className={styles.statLabel}>活跃</span>
              </div>
              <div className={styles.statItem}>
                <span className={styles.statValue}>
                  {serverDialog.categoryStats?.archivedGroupCount ?? 0}
                </span>
                <span className={styles.statLabel}>归档</span>
              </div>
              <div className={styles.statItem}>
                <span className={styles.statValue}>
                  {serverDialog.categoryStats?.groupCount ?? 0}
                </span>
                <span className={styles.statLabel}>总数</span>
              </div>
            </div>

            {isSuperAdmin ? (
              <>
                <div className={styles.divider} />
                <button
                  className={`${styles.button} ${isArchived ? styles.buttonGhost : styles.buttonDanger}`}
                  type="button"
                  onClick={() => onArchiveServer?.(serverDialog.currentServerId)}
                >
                  {isArchived ? '取消归档 Server' : '归档此 Server'}
                </button>
              </>
            ) : null}
          </div>
        )}
      </DialogFrame>

      {serverCropFile ? (
        <LazyAvatarCropDialog
          file={serverCropFile}
          onSave={handleServerCropSave}
          onCancel={() => setServerCropFile(null)}
        />
      ) : null}

      {isServerIconPickerOpen ? (
        <ServerIconPickerDialog
          serverName={serverDialog.currentServerName}
          isSaving={isSavingServerIcon}
          onCancel={() => setIsServerIconPickerOpen(false)}
          onSave={handleServerIconSave}
        />
      ) : null}
    </>
  );
}

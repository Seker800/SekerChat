import { formatFileSize } from './formatFileSize';
import { useRef } from 'react';
import { IconCloudUpload, IconRefresh, IconPlus, IconFile, IconX } from '@tabler/icons-react';
import type { GroupArtifactResponse } from '../../lib/messages-files-api';
import { apiBaseUrl, downloadFile } from '../../lib/api-core';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useTranslation } from 'react-i18next';
import styles from './RightSidebar.module.css';

export interface ArtifactsPanelModel {
  items: Array<GroupArtifactResponse & { isOptimistic?: boolean; optimisticLabel?: string }>;
  confirmation: {
    isConfirmed: boolean;
    confirmedAt: string | null;
    confirmedByUserId: string | null;
    confirmedByDisplayName: string | null;
  };
  canConfirm: boolean;
  hasArtifacts: boolean;
  isConfirming: boolean;
  isLocked: boolean;
  isUploading: boolean;
  pendingDeleteArtifactId: string;
  pendingDeleteArtifactName: string;
  onDelete: (artifactId: string) => void;
  onPick: (files: File[]) => void;
  onRefresh: () => void;
  onToggleConfirmation: () => void;
}

interface Props {
  groupId: string;
  accessToken: string;
  artifacts: ArtifactsPanelModel;
  canContribute: boolean;
  canManageArtifacts: boolean;
  isArtifactDropActive: boolean;
  onArtifactDropHandled?: () => void;
}

function ArtifactActions({
  artifacts,
  canContribute,
  mediaInputId,
  fileInputId,
  busy,
  uploadDisabled,
  isNarrowViewport,
}: {
  artifacts: ArtifactsPanelModel;
  canContribute: boolean;
  mediaInputId: string;
  fileInputId: string;
  busy: boolean;
  uploadDisabled: boolean;
  isNarrowViewport: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className={styles.sectionHead}>
      <span className={styles.sectionLabel}>{t('rightSidebar.artifacts')}</span>
      {artifacts.items.length > 0 && <span className={styles.artifactCount}>{artifacts.items.length}</span>}
      <div className={styles.sectionActions}>
        <button
          className={styles.addBtn}
          type="button"
          disabled={busy}
          onClick={() => artifacts.onRefresh()}
          title={t('rightSidebar.refreshArtifacts')}
        >
          {artifacts.isUploading || artifacts.pendingDeleteArtifactId ? (
            '…'
          ) : (
            <IconRefresh size={15} aria-hidden />
          )}
        </button>
        <label
          className={styles.addBtn}
          style={{ display: canContribute && (isNarrowViewport || artifacts.items.length > 0) ? undefined : 'none' }}
          aria-disabled={uploadDisabled}
          data-disabled={uploadDisabled}
          htmlFor={uploadDisabled ? undefined : mediaInputId}
          onClick={(event) => {
            if (uploadDisabled) {
              event.preventDefault();
            }
          }}
          title={
            artifacts.isLocked
              ? t('rightSidebar.locked')
              : artifacts.isUploading
                ? t('rightSidebar.uploading')
                : isNarrowViewport
                  ? t('composer.uploadMedia')
                  : t('rightSidebar.uploadArtifact')
          }
        >
          {artifacts.isUploading ? '…' : <IconPlus size={17} aria-hidden />}
        </label>
        {isNarrowViewport ? (
          <label
            className={styles.filePill}
            style={{ display: canContribute ? undefined : 'none' }}
            aria-disabled={uploadDisabled}
            data-disabled={uploadDisabled}
            htmlFor={uploadDisabled ? undefined : fileInputId}
            onClick={(event) => {
              if (uploadDisabled) {
                event.preventDefault();
              }
            }}
            title={
              artifacts.isLocked
                ? t('rightSidebar.locked')
                : artifacts.isUploading
                  ? t('rightSidebar.uploading')
                  : t('composer.uploadFile')
            }
          >
            <IconFile size={16} aria-hidden />
          </label>
        ) : null}
      </div>
    </div>
  );
}

export function ChannelArtifacts({
  groupId,
  accessToken,
  artifacts,
  canContribute,
  canManageArtifacts,
  isArtifactDropActive,
  onArtifactDropHandled,
}: Props) {
  const { t } = useTranslation();
  const uploadInput = useRef<HTMLInputElement>(null);
  const busy = artifacts.isUploading || Boolean(artifacts.pendingDeleteArtifactId);
  const uploadDisabled = !canContribute || artifacts.isLocked || busy;
  const isNarrowViewport = useMediaQuery('(max-width: 880px)');
  function pickFiles(event: React.ChangeEvent<HTMLInputElement>) {
    artifacts.onPick(Array.from(event.currentTarget.files ?? []));
    event.currentTarget.value = '';
  }
  const isEdgeAndroid = typeof navigator !== 'undefined' && /EdgA\//.test(navigator.userAgent);
  const mediaInputId = `artifact-media-upload-${groupId}`;
  const fileInputId = `artifact-file-upload-${groupId}`;
  const fileInputAccept = isEdgeAndroid
    ? 'application/*,text/*,.zip,.rar,.7z,.csv,.json,.xml,.md'
    : '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.rar,.7z,.txt,.md,.csv,.json,.xml,.apk,.ipa,.psd,.ai,.sketch';
  const fileInputMultiple = !isEdgeAndroid;

  async function handleDownloadArtifact(artifact: GroupArtifactResponse) {
    const downloadUrl = `${apiBaseUrl}/groups/${artifact.groupId}/artifacts/${artifact.id}/content`;
    try {
      await downloadFile(downloadUrl, artifact.originalName, accessToken);
    } catch {
      artifacts.onRefresh();
    }
  }
  function handleArtifactDrop(event: React.DragEvent<HTMLDivElement>) {
    const hasFiles = Array.from(event.dataTransfer?.types ?? []).includes('Files');
    if (!hasFiles || !canContribute) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    onArtifactDropHandled?.();
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length > 0 && !uploadDisabled) {
      artifacts.onPick(files);
    }
  }

  return (
    <div className={styles.sectionFlat}>
      <ArtifactActions
        artifacts={artifacts}
        canContribute={canContribute}
        mediaInputId={mediaInputId}
        fileInputId={fileInputId}
        busy={busy}
        uploadDisabled={uploadDisabled}
        isNarrowViewport={isNarrowViewport}
      />
      {artifacts.isLocked ? (
        <p className={styles.confirmMeta}>
          {t('rightSidebar.confirmedBy', {
            name: artifacts.confirmation.confirmedByDisplayName || t('rightSidebar.someone'),
          })}
          {artifacts.confirmation.confirmedAt
            ? ` · ${new Date(artifacts.confirmation.confirmedAt).toLocaleString()}`
            : ''}
        </p>
      ) : null}
      <input
        ref={isNarrowViewport ? undefined : uploadInput}
        id={mediaInputId}
        type="file"
        multiple
        accept={isNarrowViewport ? 'image/*,video/*' : undefined}
        className={styles.fileInput}
        style={{ display: canContribute ? undefined : 'none' }}
        disabled={uploadDisabled}
        onChange={pickFiles}
      />
      <input
        ref={isNarrowViewport ? uploadInput : undefined}
        id={fileInputId}
        type="file"
        multiple={fileInputMultiple}
        accept={fileInputAccept}
        className={styles.fileInput}
        style={{ display: canContribute ? undefined : 'none' }}
        disabled={uploadDisabled}
        onChange={pickFiles}
      />
      <div
        className={`${styles.artifactDropZone} ${isArtifactDropActive ? styles.artifactDropZoneActive : ''}`}
        hidden={
          !canContribute || artifacts.isLocked || (artifacts.items.length > 0 && !isArtifactDropActive)
        }
        onDragOver={(event) => {
          const hasFiles = Array.from(event.dataTransfer?.types ?? []).includes('Files');
          if (!hasFiles) {
            return;
          }
          event.preventDefault();
          event.dataTransfer.dropEffect = artifacts.isLocked ? 'none' : 'copy';
        }}
        onDrop={handleArtifactDrop}
        data-testid="artifact-drop-zone"
      >
        <button
          className={styles.uploadSurface}
          type="button"
          disabled={uploadDisabled}
          onClick={() => uploadInput.current?.click()}
        >
          <IconCloudUpload size={19} stroke={1.6} aria-hidden />
          {isArtifactDropActive ? t('rightSidebar.drop') : t('rightSidebar.uploadArtifact')}
        </button>
      </div>
      {artifacts.isUploading ? (
        <p className={styles.pendingNotice}>{t('rightSidebar.uploadPending')}</p>
      ) : null}
      {artifacts.pendingDeleteArtifactId ? (
        <p className={styles.pendingNotice}>
          正在删除产出文件
          {artifacts.pendingDeleteArtifactName ? `「${artifacts.pendingDeleteArtifactName}」` : ''}
          ...
        </p>
      ) : null}
      {artifacts.items.length > 0 ? (
        <div className={styles.artifactList}>
          {artifacts.items.map((artifact) => (
            <div
              key={artifact.id}
              className={`${styles.artifactRow} ${artifact.isOptimistic ? styles.artifactRowPending : ''}`}
            >
              <IconFile size={18} aria-hidden />
              <div className={styles.artifactCopy}>
                <button
                  className={`${styles.artifactNameBtn} ${artifact.fileExists === false ? styles.artifactNameBroken : ''}`}
                  type="button"
                  title={artifact.originalName}
                  onClick={() => handleDownloadArtifact(artifact)}
                  disabled={artifact.isOptimistic}
                >
                  {artifact.originalName}
                </button>
                <span>
                  {artifact.isOptimistic
                    ? `${artifact.optimisticLabel || t('rightSidebar.processing')} · ${artifact.mimeType}`
                    : formatFileSize(artifact.size)}
                </span>
              </div>

              <button
                className={styles.artifactDeleteBtn}
                type="button"
                disabled={
                  artifact.isOptimistic || !canManageArtifacts || !canContribute || uploadDisabled
                }
                onClick={() => artifacts.onDelete(artifact.id)}
                title={
                  artifact.isOptimistic
                    ? t('rightSidebar.deleteBeforeUpload')
                    : artifacts.isLocked
                      ? t('rightSidebar.locked')
                      : artifacts.pendingDeleteArtifactId === artifact.id
                        ? t('rightSidebar.deleting')
                        : canManageArtifacts
                          ? t('rightSidebar.delete')
                          : t('rightSidebar.noDeletePermission')
                }
              >
                {artifacts.pendingDeleteArtifactId === artifact.id ? (
                  '…'
                ) : (
                  <IconX size={14} aria-hidden />
                )}
              </button>
            </div>
          ))}
        </div>
      ) : !canContribute ? (
        <p className={styles.subtle}>{t('rightSidebar.empty')}</p>
      ) : null}
      {canContribute && (artifacts.items.length > 0 || artifacts.isLocked) && (
        <div className={styles.confirmFooter}>
          <button
            className={`${styles.confirmBtn} ${artifacts.isLocked ? styles.confirmBtnActive : ''}`}
            type="button"
            onClick={() => artifacts.onToggleConfirmation()}
            disabled={artifacts.isConfirming || !artifacts.canConfirm}
            title={
              !artifacts.canConfirm
                ? t('rightSidebar.cannotConfirmEmpty')
                : artifacts.isLocked
                  ? t('rightSidebar.unlock')
                  : t('rightSidebar.confirmReady')
            }
          >
            {artifacts.isConfirming
              ? t('rightSidebar.processing')
              : artifacts.isLocked
                ? t('rightSidebar.unlockAction')
                : t('rightSidebar.confirmAction')}
          </button>
        </div>
      )}
    </div>
  );
}

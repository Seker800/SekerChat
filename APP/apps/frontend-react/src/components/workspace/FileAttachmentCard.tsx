import { IconDownload, IconShare2 } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { FileIcon } from './FileIcon';
import { formatFileSize } from './formatFileSize';
import styles from './message-stream.module.css';

type FileAttachmentCardProps = {
  filename: string;
  size: number;
  canShare?: boolean;
  isSharing?: boolean;
  compact?: boolean;
  onShare: () => void;
  onDownload: () => void;
  accessory?: ReactNode;
  icon?: ReactNode;
};

export function FileAttachmentCard({
  filename,
  size,
  canShare = true,
  isSharing = false,
  compact = false,
  onShare,
  onDownload,
  accessory,
  icon,
}: FileAttachmentCardProps) {
  return (
    <div
      className={`${styles.attachment} ${styles.attachmentCard} ${compact ? styles.attachmentCompact : ''}`}
      data-testid="file-attachment-card"
    >
      <div className={styles.attachmentSummary}>
        <div className={styles.attachmentGlyph}>{icon ?? <FileIcon filename={filename} />}</div>
        <div className={styles.attachmentMeta}>
          <strong title={filename}>{filename}</strong>
          <span>{formatFileSize(size)}</span>
        </div>
      </div>
      <div className={styles.attachmentActionCluster}>
        <div
          className={styles.attachmentActions}
          role="group"
          aria-label="文件操作"
          data-layout="compact"
        >
          {canShare ? (
            <button
              className={`${styles.attachmentAction} ${isSharing ? styles.attachmentActionSharing : ''}`}
              type="button"
              aria-label={`${isSharing ? '管理分享' : '分享'} ${filename}`}
              title={isSharing ? '管理分享' : '分享'}
              data-sharing={isSharing ? 'true' : undefined}
              onClick={onShare}
            >
              <IconShare2 size={20} stroke={1.8} aria-hidden />
            </button>
          ) : null}
          <button
            className={`${styles.attachmentAction} ${styles.downloadAction}`}
            title="下载"
            type="button"
            aria-label={`下载 ${filename}`}
            onClick={onDownload}
          >
            <IconDownload size={19} stroke={2} aria-hidden />
          </button>
        </div>
        {accessory}
      </div>
    </div>
  );
}

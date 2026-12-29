import type { MultipartUploadProgress } from '../../lib/multipart-upload';
import styles from './UploadProgressBar.module.css';

export interface UploadProgressBarProps {
  fileName: string;
  percent: number;
  speedBytesPerSec: number;
  error?: string;
  progress?: MultipartUploadProgress;
  creatingMessage?: boolean;
  queued?: boolean;
}

function formatSpeed(bytesPerSec: number): string {
  if (bytesPerSec < 1024) return `${bytesPerSec} B/s`;
  if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
  return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
}

export function UploadProgressBar({
  fileName,
  percent,
  speedBytesPerSec,
  error,
  progress,
  creatingMessage,
  queued,
}: UploadProgressBarProps) {
  const stageText = creatingMessage
    ? '正在发送消息'
    : progress?.stage === 'retrying'
      ? `网络重试第 ${progress.retryAttempt} 次`
      : progress?.stage === 'finalizing'
        ? '正在完成上传'
        : percent === 100
          ? '等待服务器确认'
          : '正在上传';
  return (
    <div className={styles.wrapper}>
      <strong className={styles.fileName} title={fileName}>{fileName}</strong>
      {error ? (
        <span className={styles.error} role="alert">{error}</span>
      ) : queued ? (
        <span className={styles.waiting}>等待上传</span>
      ) : (
        <>
          <details className={styles.details}>
            <summary title="传输详情">
              {stageText}
              <span>{percent}%</span>
            </summary>
            <div className={styles.stats}>
              {formatSpeed(speedBytesPerSec)}
              {progress?.totalParts !== undefined
                ? ` · 已确认 ${progress.completedParts}/${progress.totalParts}` : ''}
              {progress?.elapsedSeconds !== undefined ? ` · 已用时 ${progress.elapsedSeconds} 秒` : ''}
            </div>
          </details>
          <progress className={styles.track} aria-label={`${fileName} 上传进度`}
            aria-valuenow={percent} aria-valuetext={`${stageText} ${percent}%`} value={percent} max={100} />
        </>
      )}
    </div>
  );
}

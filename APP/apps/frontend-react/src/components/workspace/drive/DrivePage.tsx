import { actionFeedback } from '../../../utils/actionFeedback';
import { useCallback, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  IconDownload,
  IconFile,
  IconFolder,
  IconFolderPlus,
  IconCloudUpload,
  IconUpload,
  IconTrash,
  IconPencil,
} from '@tabler/icons-react';
import { downloadFile } from '../../../lib/api-core';
import { uploadFileViaMultipart } from '../../../lib/multipart-upload';
import { hasDraggedFiles } from '../useWorkspaceFileDrop';
import {
  createDriveFolder,
  deleteDriveEntry,
  fetchDriveUsage,
  listDriveEntries,
  updateDriveEntry,
  type DriveEntry,
} from '../../../lib/drive-api';
import styles from './DrivePage.module.css';

interface DrivePageProps {
  accessToken: string;
}

function formatBytes(value: number): string {
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(2)} GB`;
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${value} B`;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

/**
 * Personal drive. One folder at a time, server-provided breadcrumb, and the
 * existing multipart upload client (resume, retry and progress) instead of a
 * drive-specific transfer path.
 */
export function DrivePage({ accessToken }: DrivePageProps) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragActive, setIsDragActive] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const listQuery = useInfiniteQuery({
    queryKey: ['drive', 'entries', folderId],
    queryFn: ({ pageParam, signal }) => listDriveEntries(accessToken, folderId, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
  const usageQuery = useQuery({
    queryKey: ['drive', 'usage'],
    queryFn: ({ signal }) => fetchDriveUsage(accessToken, signal),
  });

  const invalidateDrive = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['drive'] });
  }, [queryClient]);

  const usage = usageQuery.data;
  const usedBytes = Number(usage?.usedBytes ?? 0);
  const quotaBytes = Number(usage?.quotaBytes ?? 0);
  const usedPercent = quotaBytes > 0 ? Math.min(100, (usedBytes / quotaBytes) * 100) : 0;

  const entries = useMemo(
    () => listQuery.data?.pages.flatMap((page) => page.entries) ?? [],
    [listQuery.data],
  );

  const uploadFiles = useCallback(
    async (files: File[]) => {
      if (!files.length || isUploading) return;
      setIsUploading(true);
      setActionError(null);
      let succeeded = 0;
      let quotaBlocked = false;
      try {
        for (const [index, file] of files.entries()) {
          setUploadStatus(`正在上传 ${index + 1}/${files.length}：${file.name}`);
          setUploadPercent(0);
          try {
            await uploadFileViaMultipart(
              accessToken,
              'DRIVE_FILE',
              folderId ?? '',
              file,
              (progress) => setUploadPercent(progress.percent),
            );
            succeeded += 1;
          } catch (error) {
            setActionError(
              error instanceof Error ? error.message : `上传 ${file.name} 失败，请重试。`,
            );
            if ((error as { code?: string } | null)?.code === 'DRIVE_QUOTA_EXCEEDED') {
              quotaBlocked = true;
              break;
            }
          }
        }
      } finally {
        setIsUploading(false);
        setUploadPercent(null);
        const remaining = Math.max(0, files.length - succeeded - (quotaBlocked ? 1 : 0));
        setUploadStatus(
          quotaBlocked
            ? `网盘空间不足，已停止上传${remaining > 0 ? `，剩余 ${remaining} 个文件未上传` : ''}`
            : succeeded > 0
              ? `已上传 ${succeeded} 个文件`
              : null,
        );
        actionFeedback(succeeded === files.length ? 'upload' : 'error');
        if (succeeded > 0) invalidateDrive();
      }
    },
    [accessToken, folderId, invalidateDrive, isUploading],
  );

  const onPickFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    void uploadFiles(files);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragActive(false);
    const files = Array.from(event.dataTransfer.files ?? []);
    void uploadFiles(files);
  };

  const submitNewFolder = async () => {
    const name = newFolderName.trim();
    if (!name) return;
    setActionError(null);
    try {
      await createDriveFolder(accessToken, name, folderId);
      setNewFolderName('');
      setIsCreatingFolder(false);
      invalidateDrive();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '新建文件夹失败。');
    }
  };

  const submitRename = async (entry: DriveEntry) => {
    const name = renameValue.trim();
    if (!name || name === entry.name) {
      setRenamingId(null);
      return;
    }
    setActionError(null);
    try {
      await updateDriveEntry(accessToken, entry.id, { name });
      setRenamingId(null);
      invalidateDrive();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '重命名失败。');
    }
  };

  const removeEntry = async (entry: DriveEntry) => {
    const question =
      entry.kind === 'FOLDER'
        ? `确定删除文件夹“${entry.name}”及里面的全部内容吗？`
        : `确定删除“${entry.name}”吗？`;
    if (!window.confirm(question)) return;
    setActionError(null);
    try {
      await deleteDriveEntry(accessToken, entry.id);
      if (entry.id === folderId) setFolderId(null);
      invalidateDrive();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '删除失败。');
    }
  };

  const download = async (entry: DriveEntry) => {
    if (!entry.contentUrl) return;
    setActionError(null);
    try {
      await downloadFile(entry.contentUrl, entry.name, accessToken);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '下载失败。');
    }
  };

  const breadcrumb = listQuery.data?.pages[0]?.breadcrumb ?? [];

  return (
    <div
      className={`${styles.page} ${isDragActive ? styles.dropActive : ''}`}
      data-testid="drive-page"
      onDragOver={(event) => {
        if (!hasDraggedFiles(event.dataTransfer)) return;
        event.preventDefault();
        setIsDragActive(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setIsDragActive(false);
      }}
      onDrop={onDrop}
    >
      <header className={styles.header}>
        <nav className={styles.breadcrumb} aria-label="网盘路径">
          <button
            className={styles.crumb}
            type="button"
            onClick={() => setFolderId(null)}
            disabled={!folderId}
          >
            我的网盘
          </button>
          {breadcrumb.map((crumb) => (
            <span key={crumb.id} className={styles.crumbGroup}>
              <span className={styles.crumbSep}>/</span>
              <button
                className={styles.crumb}
                type="button"
                onClick={() => setFolderId(crumb.id)}
                disabled={crumb.id === folderId}
              >
                {crumb.name}
              </button>
            </span>
          ))}
        </nav>
        <div className={styles.actions}>
          <button
            className={styles.secondaryButton}
            type="button"
            onClick={() => {
              setIsCreatingFolder(true);
              setActionError(null);
            }}
            disabled={isCreatingFolder}
          >
            <IconFolderPlus size={17} aria-hidden /> 新建文件夹
          </button>
          <button
            className={styles.primaryButton}
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
          >
            <IconUpload size={17} aria-hidden /> 上传文件
          </button>
          <input
            ref={fileInputRef}
            className={styles.hiddenInput}
            data-testid="drive-upload-input"
            type="file"
            multiple
            onChange={onPickFiles}
          />
        </div>
      </header>

      <div className={styles.quota} data-testid="drive-quota">
        {usageQuery.isError ? (
          <span className={styles.quotaText}>配额信息加载失败</span>
        ) : (
          <>
            <div className={styles.quotaTrack}>
              <div className={styles.quotaFill} style={{ width: `${usedPercent}%` }} />
            </div>
            <span className={styles.quotaText}>
              {formatBytes(usedBytes)} / {formatBytes(quotaBytes)}
              {usage ? ` · ${usage.fileCount} 个文件` : ''}
            </span>
          </>
        )}
      </div>

      {isCreatingFolder ? (
        <form
          className={styles.inlineForm}
          onSubmit={(event) => {
            event.preventDefault();
            void submitNewFolder();
          }}
        >
          <input
            className={styles.inlineInput}
            autoFocus
            value={newFolderName}
            placeholder="文件夹名称"
            maxLength={120}
            onChange={(event) => setNewFolderName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setIsCreatingFolder(false);
                setNewFolderName('');
              }
            }}
          />
          <button className={styles.primaryButton} type="submit">
            创建
          </button>
          <button
            className={styles.secondaryButton}
            type="button"
            onClick={() => {
              setIsCreatingFolder(false);
              setNewFolderName('');
            }}
          >
            取消
          </button>
        </form>
      ) : null}

      {uploadStatus ? (
        <p className={styles.status} role="status">
          {uploadStatus}
          {uploadPercent !== null ? ` · ${uploadPercent}%` : ''}
        </p>
      ) : null}
      {actionError ? (
        <p className={styles.error} role="alert">
          {actionError}
        </p>
      ) : null}

      {listQuery.isPending ? (
        <p className={styles.status}>正在加载…</p>
      ) : listQuery.isError ? (
        <div className={styles.emptyState} data-testid="drive-error">
          <p>网盘内容加载失败：{listQuery.error.message}</p>
          <button
            className={styles.primaryButton}
            type="button"
            onClick={() => void listQuery.refetch()}
          >
            重试
          </button>
        </div>
      ) : entries.length === 0 ? (
        <div className={styles.emptyState} data-testid="drive-empty">
          <IconCloudUpload size={42} stroke={1.5} aria-hidden />
          <p>这里还没有文件</p>
          <p className={styles.hint}>把文件拖到这里，或点击“上传文件”。</p>
        </div>
      ) : (
        <>
          <ul className={styles.list}>
            {entries.map((entry) => (
              <li
                key={entry.id}
                className={styles.row}
                data-testid={`drive-entry-${entry.id}`}
                data-kind={entry.kind}
              >
                <span className={styles.icon} aria-hidden>
                  {entry.kind === 'FOLDER' ? <IconFolder size={18} /> : <IconFile size={18} />}
                </span>
                {renamingId === entry.id ? (
                  <form
                    className={styles.renameForm}
                    onSubmit={(event) => {
                      event.preventDefault();
                      void submitRename(entry);
                    }}
                  >
                    <input
                      className={styles.inlineInput}
                      autoFocus
                      value={renameValue}
                      maxLength={120}
                      onChange={(event) => setRenameValue(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') setRenamingId(null);
                      }}
                    />
                    <button className={styles.primaryButton} type="submit">
                      保存
                    </button>
                    <button
                      className={styles.secondaryButton}
                      type="button"
                      onClick={() => setRenamingId(null)}
                    >
                      取消
                    </button>
                  </form>
                ) : entry.kind === 'FOLDER' ? (
                  <button
                    className={styles.nameButton}
                    type="button"
                    onClick={() => {
                      setFolderId(entry.id);
                      setActionError(null);
                    }}
                  >
                    {entry.name}
                  </button>
                ) : (
                  <span className={styles.name}>{entry.name}</span>
                )}
                <span className={styles.meta}>
                  {entry.kind === 'FILE' ? formatBytes(entry.size) : '文件夹'}
                </span>
                <span className={styles.meta}>{formatDate(entry.updatedAt)}</span>
                <span className={styles.rowActions}>
                  {entry.kind === 'FILE' ? (
                    <button
                      className={styles.iconButton}
                      type="button"
                      title="下载"
                      aria-label={`下载 ${entry.name}`}
                      onClick={() => void download(entry)}
                    >
                      <IconDownload size={16} />
                    </button>
                  ) : null}
                  <button
                    className={styles.iconButton}
                    type="button"
                    title="重命名"
                    aria-label={`重命名 ${entry.name}`}
                    onClick={() => {
                      setRenamingId(entry.id);
                      setRenameValue(entry.name);
                    }}
                  >
                    <IconPencil size={15} />
                  </button>
                  <button
                    className={styles.iconButton}
                    type="button"
                    title="删除"
                    aria-label={`删除 ${entry.name}`}
                    onClick={() => void removeEntry(entry)}
                  >
                    <IconTrash size={16} />
                  </button>
                </span>
              </li>
            ))}
          </ul>
          {listQuery.hasNextPage ? (
            <div className={styles.loadMore}>
              <button
                className={styles.secondaryButton}
                type="button"
                disabled={listQuery.isFetchingNextPage}
                onClick={() => void listQuery.fetchNextPage()}
              >
                {listQuery.isFetchingNextPage ? '加载中…' : '加载更多'}
              </button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

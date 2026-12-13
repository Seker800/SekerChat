import { lazy, Suspense, useState, useRef } from 'react';
import { IconPaperclip } from '@tabler/icons-react';
import { getSubscriptionAttachmentViewUrl } from '../../../lib/subscriptions-api';
import { fileKey, isDownloadableAttachment } from './subscriptionEditorState';
import { formatBytes, formatStatus } from './subscriptionFormat';
import { useSubscriptionEditor, type SubscriptionEditorProps } from './useSubscriptionEditor';
import styles from '../DmSubscriptionPage.module.css';

const SubscriptionArticleEditor = lazy(() => import('./SubscriptionArticleEditor'));

export function SubscriptionEditor(props: SubscriptionEditorProps) {
  const {
    editor,
    setEditor,
    submitEditor,
    closeEditor,
    uploadEditorImage,
    queueDownloadAttachments,
  } = useSubscriptionEditor(props);
  const { accessToken, attachmentMaxBytes } = props;
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const [isDownloadAttachmentDragActive, setIsDownloadAttachmentDragActive] = useState(false);
  const submitLabel = editor.post && editor.post.status !== 'DRAFT' ? '保存修改' : '发布文章';
  return (
    <section className={styles.editorPanel} aria-label="文章编辑器">
      <header className={styles.editorTopbar} data-testid="article-editor-action-bar">
        <div className={styles.editorIdentity}>
          <button
            type="button"
            className={styles.editorBackButton}
            onClick={() => void closeEditor()}
          >
            ← 返回
          </button>
          <div>
            <span>{editor.post ? formatStatus(editor.post.status) : '草稿'}</span>
            <h2>{editor.post ? '编辑文章' : '新建文章'}</h2>
          </div>
        </div>
        <div className={styles.editorHeaderActions}>
          <span aria-live="polite">
            {editor.saveStatus === 'saving' ? '正在保存…' : null}
            {editor.saveStatus === 'saved' ? '草稿已保存' : null}
            {editor.saveStatus === 'error' ? '保存失败' : null}
          </span>
          <button
            type="button"
            className={styles.primaryButton}
            disabled={editor.isBusy}
            onClick={() => void submitEditor()}
          >
            {editor.isBusy ? '处理中…' : submitLabel}
          </button>
        </div>
      </header>
      <div className={styles.editorWorkspace}>
        <main className={styles.editorDocument}>
          <label className={styles.documentTitleField}>
            <span>标题</span>
            <input
              value={editor.input.title}
              placeholder="输入文章标题"
              onChange={(event) =>
                setEditor({
                  ...editor,
                  input: { ...editor.input, title: event.target.value },
                })
              }
              maxLength={160}
            />
          </label>
          <div className={styles.articleEditorField}>
            <Suspense fallback={<div className={styles.editorLoading}>正在加载编辑器…</div>}>
              <SubscriptionArticleEditor
                documentKey={editor.sessionKey}
                initialMarkdown={editor.input.body}
                disabled={editor.isBusy}
                onMarkdownChange={(body) =>
                  setEditor((current) =>
                    current
                      ? {
                          ...current,
                          input: { ...current.input, body },
                        }
                      : current,
                  )
                }
                uploadImage={uploadEditorImage}
                resolveImageUrl={async (attachmentId) => {
                  const result = await getSubscriptionAttachmentViewUrl(accessToken, attachmentId);
                  return result.url;
                }}
              />
            </Suspense>
          </div>
        </main>

        <aside className={styles.publishSettings} role="region" aria-label="发布设置">
          <section>
            <h3>下载附件</h3>
            <p>
              提供给读者单独下载的文件，最多 5 个，单文件最大 {formatBytes(attachmentMaxBytes)}。
            </p>
            <button
              type="button"
              className={`${styles.addAttachmentButton} ${
                isDownloadAttachmentDragActive ? styles.addAttachmentButtonDragActive : ''
              }`}
              data-workspace-file-drop="local"
              onClick={() => attachmentInputRef.current?.click()}
              onDragEnter={(event) => {
                if (!Array.from(event.dataTransfer.types).includes('Files')) return;
                event.preventDefault();
                event.stopPropagation();
                setIsDownloadAttachmentDragActive(true);
              }}
              onDragOver={(event) => {
                if (!Array.from(event.dataTransfer.types).includes('Files')) return;
                event.preventDefault();
                event.stopPropagation();
                event.dataTransfer.dropEffect = 'copy';
                setIsDownloadAttachmentDragActive(true);
              }}
              onDragLeave={(event) => {
                if (!Array.from(event.dataTransfer.types).includes('Files')) return;
                event.preventDefault();
                event.stopPropagation();
                const nextTarget = event.relatedTarget;
                if (nextTarget instanceof Node && event.currentTarget.contains(nextTarget)) return;
                setIsDownloadAttachmentDragActive(false);
              }}
              onDrop={(event) => {
                if (!Array.from(event.dataTransfer.types).includes('Files')) return;
                event.preventDefault();
                event.stopPropagation();
                setIsDownloadAttachmentDragActive(false);
                queueDownloadAttachments(Array.from(event.dataTransfer.files));
              }}
            >
              <IconPaperclip size={16} aria-hidden="true" />
              {isDownloadAttachmentDragActive ? '松开添加为下载附件' : '选择下载附件'}
            </button>
            <input
              ref={attachmentInputRef}
              className={styles.hiddenFileInput}
              type="file"
              multiple
              onChange={(event) => {
                queueDownloadAttachments(Array.from(event.target.files ?? []));
                event.currentTarget.value = '';
              }}
            />
            <small>正文图片请粘贴或拖入左侧正文；这里选择的文件会作为下载附件。</small>
            {editor.attachments.filter(isDownloadableAttachment).map((attachment) => (
              <div key={attachment.id} className={styles.uploadRow}>
                <span>{attachment.originalName}</span>
                <span>已上传</span>
              </div>
            ))}
            {editor.files.map((file) => (
              <div key={fileKey(file)} className={styles.uploadRow}>
                <span>{file.name}</span>
                <span>{editor.progress[fileKey(file)] ?? 0}%</span>
              </div>
            ))}
          </section>
          {editor.error ? <div className={styles.error}>{editor.error}</div> : null}
        </aside>
      </div>
    </section>
  );
}

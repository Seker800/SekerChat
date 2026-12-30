import { IconArrowBackUp, IconX, IconArrowUp, IconPaperclip, IconPhoto, IconPlus } from '@tabler/icons-react';
import { useLayoutEffect, useRef, type ClipboardEvent as ReactClipboardEvent } from 'react';
import { useStore } from 'zustand';
import type { StoreApi } from 'zustand/vanilla';
import { MentionDropdown } from './MentionDropdown';
import { useMentionCompletion } from './useMentionCompletion';
import type { MentionSuggestion } from './useComposer';
import { readClipboardContent, type ClipboardPart } from './clipboard-content';
import type { PasteBatchStatus } from './useClipboardBatch';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import type { MessageResponse } from '../../lib/messages-files-api';
import styles from './Composer.module.css';

let fieldSizingSupport: boolean | null = null;

/**
 * `CSS.supports` alone is not enough: some DOM shims claim support without
 * implementing layout. A hidden 10-line probe only grows when the browser
 * really applies `field-sizing`.
 */
function detectFieldSizingSupport(): boolean {
  if (
    typeof document === 'undefined' ||
    typeof CSS === 'undefined' ||
    typeof CSS.supports !== 'function' ||
    !CSS.supports('field-sizing', 'content')
  ) {
    return false;
  }

  const probe = document.createElement('textarea');
  probe.value = Array.from({ length: 10 }, () => 'line').join('\n');
  probe.style.cssText =
    'position:absolute;left:-9999px;top:0;height:auto;max-height:none;field-sizing:content;';
  document.body.appendChild(probe);
  const supported = probe.offsetHeight > 100;
  probe.remove();
  return supported;
}
import { useTranslation } from 'react-i18next';

interface ComposerProps {
  draftStore?: StoreApi<{ text: string }>;
  groupMembers?: Array<{ userId: string; displayName: string | null; email: string }>;
  channelName: string;
  text: string;
  isSending: boolean;
  isUploading: boolean;
  replyTarget: MessageResponse | null;
  onChange: (value: string) => void;
  onClearReply: () => void;
  onPickAttachments: (files: File[]) => void;
  onSend: () => void;
  onPasteContent?: (parts: ClipboardPart[]) => void;
  pasteBatch?: PasteBatchStatus | null;
  isMentionActive?: boolean;
  mentionSuggestions?: MentionSuggestion[];
  mentionActiveIndex?: number;
  onMentionNavigate?: (direction: 'up' | 'down') => void;
  onMentionSelect?: (suggestion: MentionSuggestion) => void;
  onMentionDismiss?: () => void;
}

function extensionForMimeType(mimeType: string): string {
  const normalized = mimeType.toLowerCase();
  if (normalized === 'image/png') return 'png';
  if (normalized === 'image/jpeg') return 'jpg';
  if (normalized === 'image/webp') return 'webp';
  if (normalized === 'image/gif') return 'gif';
  if (normalized === 'image/bmp') return 'bmp';
  if (normalized === 'image/svg+xml') return 'svg';
  return 'png';
}

function normalizeClipboardImageFile(file: File): File {
  if (file.name.trim()) {
    return file;
  }

  const extension = extensionForMimeType(file.type);
  return new File([file], `clipboard-image-${Date.now()}.${extension}`, {
    type: file.type || 'image/png',
    lastModified: Date.now(),
  });
}

function extractClipboardImageFiles(event: ReactClipboardEvent<HTMLTextAreaElement>): File[] {
  const directFiles = Array.from(event.clipboardData?.files ?? []).filter((file) =>
    file.type.startsWith('image/'),
  );
  if (directFiles.length > 0) {
    return directFiles.map(normalizeClipboardImageFile);
  }

  const itemFiles = Array.from(event.clipboardData?.items ?? [])
    .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter((file): file is File => file instanceof File);

  return itemFiles.map(normalizeClipboardImageFile);
}

export function Composer(props: ComposerProps) {
  return props.draftStore ? (
    <DraftComposer {...props} draftStore={props.draftStore} />
  ) : (
    <ComposerView {...props} />
  );
}

function DraftComposer({
  draftStore,
  groupMembers,
  ...props
}: ComposerProps & { draftStore: StoreApi<{ text: string }> }) {
  const text = useStore(draftStore, (state) => state.text);
  const mention = useMentionCompletion(text, groupMembers, props.onChange);
  const mentionSuggestions = mention.suggestions;
  return (
    <ComposerView
      {...props}
      text={text}
      isMentionActive={mentionSuggestions.length > 0}
      mentionSuggestions={mentionSuggestions}
      mentionActiveIndex={mention.activeIndex}
      onMentionNavigate={mention.navigate}
      onMentionSelect={mention.select}
      onMentionDismiss={() => mention.replace('')}
    />
  );
}

function ComposerView({
  channelName,
  text,
  isSending,
  replyTarget,
  onChange,
  onClearReply,
  onPickAttachments,
  onSend,
  onPasteContent,
  pasteBatch,
  isMentionActive,
  mentionSuggestions,
  mentionActiveIndex,
  onMentionNavigate,
  onMentionSelect,
  onMentionDismiss,
}: ComposerProps) {
  const { t } = useTranslation();
  const isNarrowViewport = useMediaQuery('(max-width: 880px)');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const mediaInputId = 'composer-media-input';
  const fileInputId = 'composer-file-input';
  const isEdgeAndroid = typeof navigator !== 'undefined' && /EdgA\//.test(navigator.userAgent);
  const fileInputAccept = isEdgeAndroid
    ? 'application/*,text/*,.zip,.rar,.7z,.csv,.json,.xml,.md'
    : '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.rar,.7z,.txt,.md,.csv,.json,.xml,.apk,.ipa,.psd,.ai,.sketch';
  const fileInputMultiple = !isEdgeAndroid;
  const replyId = replyTarget?.id;

  useLayoutEffect(() => {
    if (replyId) textareaRef.current?.focus({ preventScroll: true });
  }, [replyId]);

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    // `field-sizing: content` lets the browser size the textarea without a
    // write-read-write layout in every keystroke. Only older engines need the
    // measurement fallback.
    if (fieldSizingSupport === null) {
      fieldSizingSupport = detectFieldSizingSupport();
    }
    if (!textarea || fieldSizingSupport) {
      return;
    }

    const resizeTextarea = () => {
      const maxHeight = 180;
      textarea.style.height = 'auto';
      const contentHeight = textarea.scrollHeight;
      textarea.style.height = `${Math.min(contentHeight, maxHeight)}px`;
      textarea.style.overflowY = contentHeight > maxHeight ? 'auto' : 'hidden';
    };

    resizeTextarea();
    window.addEventListener('resize', resizeTextarea);
    return () => window.removeEventListener('resize', resizeTextarea);
  }, [text]);

  return (
    <div className={styles.composer} data-testid="workspace-composer-panel">
      {pasteBatch ? (
        <div
          className={styles.pasteStatus}
          role={pasteBatch.error ? 'alert' : 'status'}
          data-testid="clipboard-batch-status"
        >
          <span>
            {t('composer.pasteProgress', { sent: pasteBatch.sent, total: pasteBatch.total })}
            {pasteBatch.queued
              ? ` · ${t('composer.pasteQueued', { count: pasteBatch.queued })}`
              : ''}
            {pasteBatch.error ? ` · ${pasteBatch.error}` : ''}
          </span>
          {pasteBatch.error ? (
            <>
              {pasteBatch.unreadable ? (
                <button type="button" className={styles.bannerButton} onClick={pasteBatch.skipImages}>
                  {t('composer.pasteSkipImages', { count: pasteBatch.unreadable })}
                </button>
              ) : null}
              <button type="button" className={styles.bannerButton} onClick={pasteBatch.retry}>
                {t('composer.pasteRetry')}
              </button>
              <button type="button" className={styles.bannerButton} onClick={pasteBatch.discard}>
                {t('composer.pasteDiscard')}
              </button>
            </>
          ) : null}
        </div>
      ) : null}
      <div className={styles.shell}>
        <input
          id={mediaInputId}
          className={styles.visuallyHiddenInput}
          multiple
          accept={isNarrowViewport ? 'image/*,video/*' : undefined}
          data-testid="composer-media-input"
          type="file"
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            onPickAttachments(files);
            event.currentTarget.value = '';
          }}
        />
        <input
          id={fileInputId}
          className={styles.visuallyHiddenInput}
          multiple={fileInputMultiple}
          accept={fileInputAccept}
          data-testid="composer-attachment-input"
          type="file"
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            onPickAttachments(files);
            event.currentTarget.value = '';
          }}
        />
        <div className={styles.inputRow}>
          {replyTarget && (
            <div className={styles.reply} data-testid="reply-banner">
              <IconArrowBackUp size={18} aria-hidden />
              <div className={styles.bannerCopy}>
                <strong>{t('composer.replyingTo', {
                  name: replyTarget.sender.displayName || replyTarget.sender.email,
                })}</strong>
                <span>
                  {replyTarget.attachment && (
                    replyTarget.attachment.kind === 'image'
                      ? <IconPhoto size={14} aria-hidden />
                      : <IconPaperclip size={14} aria-hidden />
                  )}
                  {replyTarget.text?.trim() || replyTarget.attachment?.originalName}
                </span>
              </div>
              <button className={styles.cancelReply} type="button" aria-label={t('common.close')}
                onClick={() => { onClearReply(); textareaRef.current?.focus(); }}>
                <IconX size={14} stroke={2.4} aria-hidden />
              </button>
            </div>
          )}
          <label
            className={styles.attachButton}
            htmlFor={mediaInputId}
            title={isNarrowViewport ? t('composer.uploadMedia') : t('composer.uploadAttachment')}
          >
            {isNarrowViewport ? <IconPhoto size={18} /> : <IconPlus size={22} />}
          </label>
          {isNarrowViewport ? (
            <label
              className={styles.fileButton}
              htmlFor={fileInputId}
              title={t('composer.uploadFile')}
            >
              <IconPaperclip size={18} aria-hidden />
            </label>
          ) : null}
          <div className={styles.editor}>
            <textarea
              ref={textareaRef}
              className={styles.textarea}
              data-testid="message-composer"
              rows={1}
              wrap="soft"
              placeholder={t('composer.placeholder', { channelName })}
              value={text}
              onChange={(event) => onChange(event.target.value)}
              onPaste={(event) => {
                if (onPasteContent) {
                  const parts = readClipboardContent(event.clipboardData);
                  if (parts) {
                    event.preventDefault();
                    onPasteContent(parts);
                    return;
                  }
                }
                const imageFiles = extractClipboardImageFiles(event);
                if (imageFiles.length === 0) {
                  return;
                }

                event.preventDefault();
                onPickAttachments(imageFiles);
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.keyCode === 229) {
                  return;
                }

                if (isMentionActive && mentionSuggestions && mentionSuggestions.length > 0) {
                  if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    onMentionNavigate?.('up');
                    return;
                  }
                  if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    onMentionNavigate?.('down');
                    return;
                  }
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    const idx = mentionActiveIndex ?? 0;
                    const suggestion = mentionSuggestions[idx];
                    if (suggestion) {
                      onMentionSelect?.(suggestion);
                    }
                    return;
                  }
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    onMentionDismiss?.();
                    return;
                  }
                }

                if (event.key === 'Enter' && !event.shiftKey && text.trim()) {
                  event.preventDefault();
                  onSend();
                }
              }}
            />
            {isMentionActive && mentionSuggestions && mentionSuggestions.length > 0 ? (
              <MentionDropdown
                suggestions={mentionSuggestions}
                activeIndex={mentionActiveIndex ?? 0}
                onSelect={(suggestion) => onMentionSelect?.(suggestion)}
              />
            ) : null}
          </div>
          <div className={styles.primaryActions} data-testid="workspace-primary-actions">
            <button
              className={styles.send}
              disabled={!text.trim()}
              onClick={onSend}
              aria-label={isSending ? t('composer.sending') : t('composer.send')}
              title={t('composer.send')}
            >
              <IconArrowUp size={18} stroke={2.5} aria-hidden />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

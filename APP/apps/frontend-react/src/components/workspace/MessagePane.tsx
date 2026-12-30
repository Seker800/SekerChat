import type { MentionMember } from './useMentionCompletion';
import { useCallback, useEffect, useRef, useState, type RefCallback } from 'react';
import { useResolvedAccessToken } from '../../auth/AuthContext';
import type { MessageResponse } from '../../lib/messages-files-api';
import type { PendingUpload } from './useComposer';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';
import { ImagePreviewDialog } from '../media/image-preview/ImagePreviewDialog';
import { MessageList, type MessageListNavigation } from './MessageList';
import { MessageMediaProvider } from './media/MessageMediaProvider';
import { fallbackCopyText } from './messagePaneUtils';
import type { MessageArtifactAction } from './messageArtifactAction';
import styles from './message-stream.module.css';
import { useImagePreviewState } from '../media/image-preview/useImagePreviewState';
import { useUnreadReading } from './useUnreadReading';
import { useMessageScrollAnchor } from './useMessageScrollAnchor';
import { useTranslation } from 'react-i18next';
import type { VisibleMessageAnchor } from './messageViewportCoordinator';

interface MessagePaneProps {
  activeGroupId: string;
  messages: MessageResponse[];
  currentUserId: string;
  currentUserMentionTargets?: string[];
  groupMembers?: MentionMember[];
  canManageFileShare?: (attachment: NonNullable<MessageResponse['attachment']>) => boolean;
  artifactAction?: MessageArtifactAction;
  isLoadingMessages?: boolean;
  messageLoadError?: string | null;
  unreadCount?: number;
  readSuspended?: boolean;
  onVisibleLatestMessage?: (sequence: string) => void;
  onLoadOlderMessages?: () => void | Promise<boolean>;
  hasMoreOlderMessages?: boolean;
  isLoadingOlderMessages?: boolean;
  onRetryLoad?: () => void;
  onReply: (messageId: string) => void;
  onUnsupportedAction?: (message: string) => void;
  onCopyMessage?: (message: string) => void;
  onEditMessage?: (messageId: string, text: string) => void;
  onSetGroupCover?: (messageId: string) => void;
  onRevokeMessage?: (messageId: string) => void;
  pendingUploads?: PendingUpload[];
  onClearPendingError?: (localId: string) => void;
  onRetryPendingUpload?: (localId: string) => void;
  onRetryPendingMessage?: (localId: string) => void;
}

export function MessagePane({
  activeGroupId,
  messages,
  currentUserId,
  currentUserMentionTargets,
  groupMembers,
  canManageFileShare,
  artifactAction,
  isLoadingMessages,
  messageLoadError,
  unreadCount = 0,
  readSuspended = false,
  onVisibleLatestMessage,
  onLoadOlderMessages,
  hasMoreOlderMessages,
  isLoadingOlderMessages,
  onRetryLoad,
  onReply,
  onUnsupportedAction,
  onCopyMessage,
  onEditMessage,
  onSetGroupCover,
  onRevokeMessage,
  pendingUploads,
  onClearPendingError,
  onRetryPendingUpload,
  onRetryPendingMessage,
}: MessagePaneProps) {
  const { t } = useTranslation();
  const resolvedAccessToken = useResolvedAccessToken();
  const navigationRef = useRef<MessageListNavigation | null>(null);
  const messageRefs = useRef(new Map<string, HTMLElement>());
  const receiptContainerRefs = useRef(new Map<string, HTMLDivElement>());
  const [menuState, setMenuState] = useState<{
    item: MessageResponse;
    x: number;
    y: number;
  } | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [activeReceiptMessageId, setActiveReceiptMessageId] = useState<string | null>(null);
  const restoreVirtualAnchor = useCallback((anchor: VisibleMessageAnchor) => {
    return navigationRef.current?.restoreAnchor(anchor) ?? false;
  }, []);
  const captureVirtualAnchor = useCallback(
    () => navigationRef.current?.captureAnchor() ?? null,
    [],
  );
  const { browseUnread, handleContentResized, handleScroll, streamRef } = useMessageScrollAnchor({
    activeGroupId,
    currentUserId,
    hasMoreOlderMessages,
    messages,
    onLoadOlderMessages,
    restoreVirtualAnchor,
    captureVirtualAnchor,
  });
  const imagePreview = useImagePreviewState();
  const { divider, jump, jumpTo } = useUnreadReading({
    streamRef, navigationRef, messages, unreadCount, browseUnread,
    suspended: Boolean(readSuspended || isLoadingMessages || messageLoadError || imagePreview.previewImage),
    hasMore: hasMoreOlderMessages,
    loadingOlder: isLoadingOlderMessages,
    loadOlder: onLoadOlderMessages,
    onRead: onVisibleLatestMessage,
  });
  const handleCloseMenu = useCallback(() => {
    setMenuState(null);
  }, []);

  useEffect(() => {
    if (!editingMessageId) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setEditingMessageId(null);
        setEditText('');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [editingMessageId]);

  useEffect(() => {
    if (!activeReceiptMessageId) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setActiveReceiptMessageId(null);
      }
    };

    const handlePointerDown = (event: MouseEvent) => {
      const container = receiptContainerRefs.current.get(activeReceiptMessageId);
      if (!container) {
        setActiveReceiptMessageId(null);
        return;
      }

      if (!container.contains(event.target as Node)) {
        setActiveReceiptMessageId(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('mousedown', handlePointerDown);
    };
  }, [activeReceiptMessageId]);

  const refCallbackCacheRef = useRef(new Map<string, RefCallback<HTMLElement>>());
  const receiptRefCallbackCacheRef = useRef(new Map<string, RefCallback<HTMLDivElement>>());

  const registerMessageRef = useCallback((messageId: string): RefCallback<HTMLElement> => {
    const cached = refCallbackCacheRef.current.get(messageId);
    if (cached) return cached;
    const callback: RefCallback<HTMLElement> = (node) => {
      if (node) {
        messageRefs.current.set(messageId, node);
        return;
      }
      messageRefs.current.delete(messageId);
      refCallbackCacheRef.current.delete(messageId);
    };
    refCallbackCacheRef.current.set(messageId, callback);
    return callback;
  }, []);

  const registerReceiptContainerRef = useCallback(
    (messageId: string): RefCallback<HTMLDivElement> => {
      const cached = receiptRefCallbackCacheRef.current.get(messageId);
      if (cached) return cached;
      const callback: RefCallback<HTMLDivElement> = (node) => {
        if (node) {
          receiptContainerRefs.current.set(messageId, node);
          return;
        }
        receiptContainerRefs.current.delete(messageId);
        receiptRefCallbackCacheRef.current.delete(messageId);
      };
      receiptRefCallbackCacheRef.current.set(messageId, callback);
      return callback;
    },
    [],
  );

  // Clean up stale callback caches when the active group changes.
  useEffect(() => {
    refCallbackCacheRef.current.clear();
    receiptRefCallbackCacheRef.current.clear();
    messageRefs.current.clear();
    receiptContainerRefs.current.clear();
  }, [activeGroupId]);

  async function copyMessage(item: MessageResponse) {
    const text = item.text || item.attachment?.originalName || t('messages.noCopyableText');
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        onCopyMessage?.(t('messages.copied'));
        return;
      }
    } catch {}

    if (fallbackCopyText(text)) {
      onCopyMessage?.(t('messages.copied'));
      return;
    }

    onUnsupportedAction?.(t('messages.clipboardUnavailable'));
  }

  const jumpToMessage = useCallback(
    (messageId: string) => {
      const target = messageRefs.current.get(messageId);
      if (!target && navigationRef.current?.jumpToMessage(messageId)) return;
      if (!target) {
        onUnsupportedAction?.(t('messages.originalUnavailable'));
        return;
      }

      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },
    [onUnsupportedAction, t],
  );

  const handleContextMenu = useCallback(
    (item: MessageResponse, position: { x: number; y: number }) => {
      setMenuState({ item, ...position });
    },
    [],
  );

  const menuItems: ContextMenuItem[] = menuState
    ? (() => {
        const isSystem = menuState.item.type === 'system';
        const ownMessage = menuState.item.senderId === currentUserId;
        const notRevoked = !menuState.item.revokedAt;
        const canEdit = ownMessage && notRevoked && menuState.item.type === 'text';
        const canSelfRevoke = ownMessage && notRevoked;

        if (isSystem) {
          return [
            {
              key: 'copy',
              label: t('messages.copy'),
              onSelect: () => {
                void copyMessage(menuState.item);
              },
            },
          ];
        }

        return [
          {
            key: 'reply',
            label: t('messages.reply'),
            onSelect: () => onReply(menuState.item.id),
          },
          {
            key: 'copy',
            label: t('messages.copy'),
            onSelect: () => {
              void copyMessage(menuState.item);
            },
          },
          ...(onSetGroupCover && notRevoked && menuState.item.attachment?.kind === 'image'
            ? [{
                key: 'set-group-cover',
                label: t('messages.setGroupCover'),
                onSelect: () => onSetGroupCover(menuState.item.id),
              }]
            : []),
          ...(menuState.item.replyTo
            ? [
                {
                  key: 'jump-original' as const,
                  label: t('messages.jumpOriginal'),
                  onSelect: () => {
                    jumpToMessage(menuState.item.replyTo!.id);
                  },
                },
              ]
            : []),
          ...(canEdit
            ? [
                {
                  key: 'edit' as const,
                  label: t('messages.edit'),
                  separatorBefore: true,
                  onSelect: () => {
                    setEditingMessageId(menuState.item.id);
                    setEditText(menuState.item.text ?? '');
                    handleCloseMenu();
                  },
                },
              ]
            : []),
          ...(canSelfRevoke
            ? [
                {
                  key: 'revoke' as const,
                  label: t('messages.revoke'),
                  danger: true,
                  separatorBefore: !canEdit,
                  onSelect: () => {
                    onRevokeMessage?.(menuState.item.id);
                    handleCloseMenu();
                  },
                },
              ]
            : []),
        ];
      })()
    : [];

  return (
    <section
      ref={streamRef}
      className={styles.stream}
      data-testid="workspace-surface"
      onScroll={handleScroll}
    >
      <MessageMediaProvider rootRef={streamRef} scopeKey={activeGroupId}>
        <MessageList
          key={activeGroupId}
          streamRef={streamRef}
          unreadDivider={divider}
          navigationRef={navigationRef}
          accessToken={resolvedAccessToken}
          activeReceiptMessageId={activeReceiptMessageId}
          currentUserId={currentUserId}
          groupMembers={groupMembers}
          currentUserMentionTargets={currentUserMentionTargets}
          canManageFileShare={canManageFileShare}
          artifactAction={artifactAction}
          editText={editText}
          editingMessageId={editingMessageId}
          hasMoreOlderMessages={hasMoreOlderMessages}
          isLoadingMessages={isLoadingMessages}
          loadError={messageLoadError}
          onRetryLoad={onRetryLoad}
          isLoadingOlderMessages={isLoadingOlderMessages}
          messages={messages}
          pendingUploads={pendingUploads}
          registerMessageRef={registerMessageRef}
          registerReceiptContainerRef={registerReceiptContainerRef}
          onClearPendingError={onClearPendingError}
          onContextMenu={handleContextMenu}
          onEditMessage={onEditMessage}
          onJumpToMessage={jumpToMessage}
          onPreviewImage={imagePreview.setPreviewImage}
          onReply={onReply}
          onRetryPendingUpload={onRetryPendingUpload}
          onRetryPendingMessage={onRetryPendingMessage}
          onMessageContentResized={handleContentResized}
          onSetActiveReceiptMessageId={setActiveReceiptMessageId}
          onSetEditingMessageId={setEditingMessageId}
          onSetEditText={setEditText}
        />
      </MessageMediaProvider>
      {jump && unreadCount > 0 && (
        <div className={styles.unreadFloat}>
          <button type="button" onClick={() => jumpTo(jump.id)} data-testid="jump-unread">
            {jump.up ? '↑' : '↓'} {t('messages.jumpUnread', { count: unreadCount })}
          </button>
        </div>
      )}
      {imagePreview.previewImage ? (
        <ImagePreviewDialog
          activeDimensions={imagePreview.activeDimensions}
          canPan={imagePreview.canPan}
          fitScale={imagePreview.fitScale}
          image={imagePreview.previewImage}
          offset={imagePreview.previewOffset}
          scale={imagePreview.previewScale}
          stageRef={imagePreview.previewStageRef}
          onClose={imagePreview.closePreview}
          onImageLoad={imagePreview.setPreviewNaturalSize}
          onImagePointerDown={imagePreview.handlePreviewPointerDown}
          onWheel={imagePreview.handlePreviewWheel}
        />
      ) : null}
      <ContextMenu
        items={menuItems}
        position={menuState ? { x: menuState.x, y: menuState.y } : null}
        onClose={handleCloseMenu}
      />
    </section>
  );
}

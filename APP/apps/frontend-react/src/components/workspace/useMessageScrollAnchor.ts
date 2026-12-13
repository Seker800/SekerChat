import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { MessageResponse } from '../../lib/messages-files-api';
import {
  captureVisibleMessageAnchor,
  classifyMessageListMutation,
  createMessageListSignature,
  isAtLatestEdge,
  isInsideTopBand,
  modeAfterUserScroll,
  restoreVisibleMessageAnchor,
  shouldReportLatestVisible,
  type MessageListSignature,
  type MessageViewportMode,
  type VisibleMessageAnchor,
} from './messageViewportCoordinator';

interface UseMessageScrollAnchorOptions {
  activeGroupId: string;
  currentUserId: string;
  hasMoreOlderMessages?: boolean;
  messages: MessageResponse[];
  onLoadOlderMessages?: () => void | Promise<boolean>;
  onVisibleLatestMessage?: () => void;
  restoreVirtualAnchor?: (anchor: VisibleMessageAnchor) => boolean;
  captureVirtualAnchor?: () => VisibleMessageAnchor | null;
}

type ScrollWriteReason = 'latest-edge' | 'older-anchor';

function signatureFromMessages(messages: MessageResponse[]) {
  return createMessageListSignature(messages.map((message) => message.id));
}

export function useMessageScrollAnchor({
  activeGroupId,
  currentUserId,
  hasMoreOlderMessages,
  messages,
  onLoadOlderMessages,
  onVisibleLatestMessage,
  restoreVirtualAnchor,
  captureVirtualAnchor,
}: UseMessageScrollAnchorOptions) {
  const streamRef = useRef<HTMLElement | null>(null);
  const modeRef = useRef<MessageViewportMode>('PinnedToBottom');
  const lastGroupIdRef = useRef(activeGroupId);
  const lastVisibleMessageIdRef = useRef('');
  const olderLoadAnchorRef = useRef<VisibleMessageAnchor | null>(null);
  const currentSignature = useMemo(() => signatureFromMessages(messages), [messages]);
  const previousSignatureRef = useRef<MessageListSignature>(currentSignature);
  const hasScrolledInitialViewRef = useRef(false);
  const latestScrollWriteRef = useRef<{ reason: ScrollWriteReason } | null>(null);
  const loadRequestIdRef = useRef(0);
  const lastMessage = messages.at(-1) ?? null;
  const lastMessageId = lastMessage?.id ?? '';
  const isLocalSendingMessage =
    lastMessage?.senderId === currentUserId && Boolean(lastMessage.isSending);

  const markProgrammaticScroll = useCallback((reason: ScrollWriteReason) => {
    latestScrollWriteRef.current = { reason };
    window.requestAnimationFrame(() => {
      if (latestScrollWriteRef.current?.reason === reason) {
        latestScrollWriteRef.current = null;
      }
    });
  }, []);

  const writeScrollTop = useCallback((element: HTMLElement, value: number, reason: ScrollWriteReason) => {
    markProgrammaticScroll(reason);
    element.scrollTop = value;
  }, [markProgrammaticScroll]);

  const scrollStreamToBottom = useCallback((force = false) => {
    const element = streamRef.current;

    if (!element) {
      return;
    }

    if (!force && modeRef.current !== 'PinnedToBottom') {
      return;
    }

    window.requestAnimationFrame(() => {
      writeScrollTop(element, element.scrollHeight, 'latest-edge');
      modeRef.current = 'PinnedToBottom';
    });
  }, [writeScrollTop]);

  const settleOlderLoad = useCallback(() => {
    olderLoadAnchorRef.current = null;
    if (modeRef.current === 'LoadingOlder') {
      modeRef.current = 'TopEdgeCooldown';
    }
  }, []);

  const restoreOlderAnchor = useCallback(() => {
    const element = streamRef.current;
    const anchor = olderLoadAnchorRef.current;
    if (!element || !anchor || modeRef.current !== 'LoadingOlder') {
      return false;
    }
    if (restoreVirtualAnchor?.(anchor)) {
      markProgrammaticScroll('older-anchor');
      return true;
    }

    markProgrammaticScroll('older-anchor');
    restoreVisibleMessageAnchor(element, anchor);
    return true;
  }, [markProgrammaticScroll, restoreVirtualAnchor]);

  const startOlderLoad = useCallback(() => {
    const element = streamRef.current;
    if (!element || !hasMoreOlderMessages || modeRef.current !== 'TopEdgeArmed') {
      return;
    }

    modeRef.current = 'LoadingOlder';
    const anchor = captureVisibleMessageAnchor(element);
    olderLoadAnchorRef.current = anchor.messageId ? anchor : (captureVirtualAnchor?.() ?? anchor);
    const requestId = ++loadRequestIdRef.current;

    // Query cache writes can resolve before React commits the new rows. Only the layout
    // effect may release a successful prepend. Empty pages and failures have no commit.
    Promise.resolve(onLoadOlderMessages?.()).then((prepended) => {
      if (!prepended && requestId === loadRequestIdRef.current) settleOlderLoad();
    });
  }, [hasMoreOlderMessages, onLoadOlderMessages, settleOlderLoad, captureVirtualAnchor]);

  const handleScroll = useCallback(() => {
    const element = streamRef.current;
    if (!element) {
      return;
    }

    const programmaticWrite = latestScrollWriteRef.current;
    if (programmaticWrite) {
      if (modeRef.current === 'PinnedToBottom' && !isAtLatestEdge(element)) {
        modeRef.current = 'BrowsingHistory';
      }
      return;
    }

    modeRef.current = modeAfterUserScroll(modeRef.current, element, Boolean(hasMoreOlderMessages));

    if (modeRef.current === 'TopEdgeArmed' && isInsideTopBand(element)) {
      // Let virtual rows for the new scroll offset commit before capturing the
      // visible anchor. The scroll event can arrive while only old rows exist.
      window.requestAnimationFrame(startOlderLoad);
    }
  }, [hasMoreOlderMessages, startOlderLoad]);

  const handleContentResized = useCallback(() => {
    const element = streamRef.current;
    if (!element) {
      return;
    }

    if (modeRef.current === 'PinnedToBottom') {
      scrollStreamToBottom();
      return;
    }

    if (modeRef.current === 'LoadingOlder') {
      restoreOlderAnchor();
    }
  }, [restoreOlderAnchor, scrollStreamToBottom]);

  useEffect(() => {
    modeRef.current = 'PinnedToBottom';
    olderLoadAnchorRef.current = null;
  }, [activeGroupId]);

  useLayoutEffect(() => {
    const element = streamRef.current;
    if (!element) {
      return;
    }

    const previousSignature = previousSignatureRef.current;
    previousSignatureRef.current = currentSignature;
    const mutation = classifyMessageListMutation(previousSignature, currentSignature);

    if (lastGroupIdRef.current !== activeGroupId) {
      lastGroupIdRef.current = activeGroupId;
      modeRef.current = 'PinnedToBottom';
      hasScrolledInitialViewRef.current = false;
    }

    if (!hasScrolledInitialViewRef.current) {
      hasScrolledInitialViewRef.current = true;
      scrollStreamToBottom(true);
      return;
    }

    if (modeRef.current === 'LoadingOlder') {
      if (previousSignature.firstId !== currentSignature.firstId) {
        restoreOlderAnchor();
        settleOlderLoad();
      }
      return;
    }

    if (!isLocalSendingMessage && !mutation.didChange) {
      return;
    }

    if (mutation.didReplaceOnly && !isLocalSendingMessage) {
      return;
    }

    if (modeRef.current !== 'PinnedToBottom') {
      return;
    }

    scrollStreamToBottom();
  }, [
    activeGroupId,
    isLocalSendingMessage,
    lastMessageId,
    currentSignature,
    scrollStreamToBottom,
    restoreOlderAnchor,
    settleOlderLoad,
  ]);

  useLayoutEffect(() => {
    const element = streamRef.current;
    if (!element || typeof ResizeObserver === 'undefined') {
      return;
    }

    const observer = new ResizeObserver(() => {
      handleContentResized();
    });

    observer.observe(element);

    return () => {
      observer.disconnect();
    };
  }, [activeGroupId, handleContentResized]);

  useEffect(() => {
    if (!lastMessageId) {
      lastVisibleMessageIdRef.current = '';
      return;
    }

    if (!shouldReportLatestVisible(
      modeRef.current,
      lastMessageId,
      lastVisibleMessageIdRef.current,
      typeof document === 'undefined' || document.visibilityState === 'visible',
    )) {
      return;
    }

    lastVisibleMessageIdRef.current = lastMessageId;
    onVisibleLatestMessage?.();
  }, [lastMessageId, onVisibleLatestMessage]);

  return {
    handleContentResized,
    handleScroll,
    scrollToLatestEdge: scrollStreamToBottom,
    streamRef,
  };
}

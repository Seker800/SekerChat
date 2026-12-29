import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import type { MessageResponse } from '../../lib/messages-files-api';
import {
  captureVisibleMessageAnchor,
  classifyMessageListMutation,
  createMessageListSignature,
  isAtLatestEdge,
  isInsideTopBand,
  modeAfterUserScroll,
  restoreVisibleMessageAnchor,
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
  restoreVirtualAnchor,
  captureVirtualAnchor,
}: UseMessageScrollAnchorOptions) {
  const streamRef = useRef<HTMLElement | null>(null);
  const modeRef = useRef<MessageViewportMode>('PinnedToBottom');
  const lastGroupIdRef = useRef(activeGroupId);
  const olderLoadAnchorRef = useRef<VisibleMessageAnchor | null>(null);
  const currentSignature = useMemo(() => signatureFromMessages(messages), [messages]);
  const previousSignatureRef = useRef<MessageListSignature>(currentSignature);
  const hasScrolledInitialViewRef = useRef(false);
  const latestScrollWriteRef = useRef<{ reason: ScrollWriteReason; top?: number } | null>(null);
  const loadRequestIdRef = useRef(0);
  const lastMessage = messages.at(-1) ?? null;
  const lastMessageId = lastMessage?.id ?? '';
  const isLocalSendingMessage =
    lastMessage?.senderId === currentUserId && Boolean(lastMessage.isSending);

  const markProgrammaticScroll = useCallback((reason: ScrollWriteReason) => {
    const write = { reason, top: streamRef.current?.scrollTop };
    latestScrollWriteRef.current = write;
    window.requestAnimationFrame(() => {
      if (latestScrollWriteRef.current === write) latestScrollWriteRef.current = null;
    });
  }, []);

  const writeScrollTop = useCallback((element: HTMLElement, value: number, reason: ScrollWriteReason) => {
    element.scrollTop = value;
    markProgrammaticScroll(reason);
  }, [markProgrammaticScroll]);

  const scrollStreamToBottom = useCallback((initial = false) => {
    const element = streamRef.current;
    if (!element || modeRef.current !== 'PinnedToBottom') return;

    const pin = () => {
      if (element !== streamRef.current || modeRef.current !== 'PinnedToBottom') return;
      writeScrollTop(element, element.scrollHeight, 'latest-edge');
    };
    // Allow initial rows to mount. Subsequent size changes must pin during
    // layout, before media observers measure a transient viewport.
    if (initial) window.requestAnimationFrame(pin);
    else pin();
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
      // A layout change between the write and scroll event is not a user scroll.
      if (modeRef.current === 'PinnedToBottom' && element.scrollTop !== programmaticWrite.top &&
          !isAtLatestEdge(element)) {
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

  const browseUnread = useCallback(() => {
    modeRef.current = 'BrowsingHistory';
    markProgrammaticScroll('older-anchor');
    const element = streamRef.current;
    requestAnimationFrame(() => {
      if (element && streamRef.current === element &&
          element.scrollHeight - element.scrollTop - element.clientHeight <= 1) {
        modeRef.current = 'PinnedToBottom';
      }
    });
  }, [markProgrammaticScroll]);

  return {
    browseUnread,
    handleContentResized,
    handleScroll,
    scrollToLatestEdge: scrollStreamToBottom,
    streamRef,
  };
}

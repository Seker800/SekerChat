import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import {
  listMessages,
  type MessageListResponse,
  type MessageResponse,
} from '../../lib/messages-files-api';
import { advanceReadCursor } from '../../lib/groups-api';
import type { GroupResponse } from '../../lib/groups-api';
import { hasPendingSends } from '../../hooks/localMessageTracker';
import {
  mergeLatestMessagePage,
  mergeOlderMessagePage,
  patchTimelineMessage,
  refreshMessageTimeline,
  type MessageTimeline,
} from '../../lib/message-timeline';
import { ReadCursorCoordinator } from './readCursorCoordinator';

/** The selected channel's badge is cleared locally before the cursor commit lands. */
function clearGroupUnread(queryClient: ReturnType<typeof useQueryClient>, groupId: string): void {
  // Returning undefined skips the write, including the query's freshness timestamp.
  const clear = (groups: GroupResponse[] | undefined) => {
    if (!groups) return undefined;
    const index = groups.findIndex((group) => group.id === groupId);
    if (index < 0 || groups[index].unreadCount === 0) return undefined;
    const updated = groups.slice();
    updated[index] = { ...groups[index], unreadCount: 0 };
    return updated;
  };
  queryClient.setQueryData<GroupResponse[]>(['groups'], clear);
  queryClient.setQueryData<GroupResponse[]>(['dms'], clear);
  queryClient.setQueryData<GroupResponse>(['group', groupId], (current) =>
    current && current.unreadCount !== 0 ? { ...current, unreadCount: 0 } : undefined,
  );
}

interface UseMessageListInput {
  accessToken: string;
  selectedGroupId: string;
  initialMessages?: MessageListResponse | null;
  initialMessagesUpdatedAt?: number;
  canAdvanceReadCursor?: boolean;
  onError: (text: string) => void;
}

interface UseMessageListOutput {
  messagesQuery: UseQueryResult<MessageListResponse>;
  messages: MessageResponse[];
  olderMessagesCursor: string | null;
  isLoadingOlderMessages: boolean;
  loadOlderMessages: () => Promise<boolean>;
  patchLoadedMessage: (updatedMessage: MessageResponse) => void;
  handleVisibleLatestMessage: () => void;
}

export function useMessageList({
  accessToken,
  selectedGroupId,
  initialMessages,
  initialMessagesUpdatedAt,
  canAdvanceReadCursor = true,
  onError,
}: UseMessageListInput): UseMessageListOutput {
  const queryClient = useQueryClient();
  const [isLoadingOlderMessages, setIsLoadingOlderMessages] = useState(false);
  const olderRequest = useRef<AbortController | null>(null);
  const accessTokenRef = useRef(accessToken);
  accessTokenRef.current = accessToken;
  const readCursorCoordinatorRef = useRef<ReadCursorCoordinator | null>(null);
  if (!readCursorCoordinatorRef.current) {
    readCursorCoordinatorRef.current = new ReadCursorCoordinator(
      (groupId, eventSequence) =>
        advanceReadCursor(accessTokenRef.current, groupId, eventSequence).then(() => {
          // A list refetch may have restored the server's unread count while the
          // cursor was inside its window; re-assert the local read state.
          clearGroupUnread(queryClient, groupId);
        }),
      (error, groupId) => {
        console.error('advanceReadCursor failed:', error);
        void queryClient.invalidateQueries({ queryKey: ['groups'] });
        void queryClient.invalidateQueries({ queryKey: ['dms'] });
        void queryClient.invalidateQueries({ queryKey: ['group', groupId] });
      },
      { coalesceMs: 2_500 },
    );
  }

  useEffect(() => {
    const coordinator = readCursorCoordinatorRef.current;
    return () => coordinator?.flush();
  }, []);

  const messagesQuery = useQuery({
    queryKey: ['messages', selectedGroupId],
    queryFn: ({ signal }) => refreshMessageTimeline(
      async (cursor) => {
        signal.throwIfAborted();
        const page = await listMessages(accessToken, selectedGroupId, { cursor, limit: 50, signal });
        signal.throwIfAborted();
        return page;
      },
      () => queryClient.getQueryData<MessageTimeline>(['messages', selectedGroupId]),
    ),
    enabled: Boolean(selectedGroupId),
    staleTime: (query) => (query.state.data as MessageTimeline | undefined)?.isPartial ? 0 : 10 * 1000,
    initialData: initialMessages?.groupId === selectedGroupId
      ? mergeLatestMessagePage(undefined, initialMessages)
      : undefined,
    initialDataUpdatedAt:
      initialMessages?.groupId === selectedGroupId ? initialMessagesUpdatedAt : undefined,
  });

  const messages = messagesQuery.data?.items ?? [];
  const olderMessagesCursor =
    messagesQuery.data?.groupId === selectedGroupId
      ? (messagesQuery.data?.nextCursor ?? null)
      : null;

  useEffect(() => {
    setIsLoadingOlderMessages(false);
    return () => {
      olderRequest.current?.abort();
      olderRequest.current = null;
    };
  }, [selectedGroupId]);

  const markSelectedGroupRead = useCallback(() => {
    if (!canAdvanceReadCursor || hasPendingSends(selectedGroupId) || !selectedGroupId) return;

    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    const latest = messages.at(-1);
    if (!latest?.eventSequence) return;

    readCursorCoordinatorRef.current?.observe(selectedGroupId, latest.eventSequence);
    clearGroupUnread(queryClient, selectedGroupId);
  }, [canAdvanceReadCursor, messages, queryClient, selectedGroupId]);

  const patchLoadedMessage = useCallback(
    (updatedMessage: MessageResponse) => {
      queryClient.setQueryData<MessageTimeline>(['messages', updatedMessage.groupId], (current) =>
        patchTimelineMessage(current, updatedMessage.groupId, updatedMessage),
      );
    },
    [queryClient],
  );

  const loadOlderMessages = useCallback(async () => {
    if (!selectedGroupId || !olderMessagesCursor || olderRequest.current) return false;

    const request = new AbortController();
    olderRequest.current = request;

    setIsLoadingOlderMessages(true);
    try {
      const olderPage = await listMessages(accessToken, selectedGroupId, {
        cursor: olderMessagesCursor,
        limit: 50,
        signal: request.signal,
      });
      if (request.signal.aborted) return false;

      const key = ['messages', selectedGroupId];
      const previous = queryClient.getQueryData<MessageTimeline>(key);
      const merged = mergeOlderMessagePage(previous, olderPage);
      queryClient.setQueryData(key, merged);
      return merged.items[0]?.id !== previous?.items[0]?.id;
    } catch (error) {
      if (request.signal.aborted) return false;
      console.error('loadOlderMessages failed:', error);
      onError(error instanceof Error ? error.message : '加载更早消息失败。');
      return false;
    } finally {
      if (olderRequest.current === request) {
        olderRequest.current = null;
        setIsLoadingOlderMessages(false);
      }
    }
  }, [accessToken, olderMessagesCursor, queryClient, selectedGroupId]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'hidden') {
        // Leaving the page must not swallow a cursor still inside its window.
        readCursorCoordinatorRef.current?.flush();
        return;
      }
      markSelectedGroupRead();
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [markSelectedGroupRead]);

  const handleVisibleLatestMessage = useCallback(() => {
    markSelectedGroupRead();
  }, [markSelectedGroupRead]);

  return {
    messagesQuery,
    messages,
    olderMessagesCursor,
    isLoadingOlderMessages,
    loadOlderMessages,
    patchLoadedMessage,
    handleVisibleLatestMessage,
  };
}

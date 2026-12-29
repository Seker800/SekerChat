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

/** Never clear items beyond the observed row, including new arrivals during the request. */
function updateGroupUnread(queryClient: ReturnType<typeof useQueryClient>, groupId: string, remaining: number): void {
  // Returning undefined skips the write, including the query's freshness timestamp.
  const clear = (groups: GroupResponse[] | undefined) => {
    if (!groups) return undefined;
    const index = groups.findIndex((group) => group.id === groupId);
    if (index < 0 || groups[index].unreadCount <= remaining) return undefined;
    const updated = groups.slice();
    updated[index] = { ...groups[index], unreadCount: remaining };
    return updated;
  };
  queryClient.setQueryData<GroupResponse[]>(['groups'], clear);
  queryClient.setQueryData<GroupResponse[]>(['dms'], clear);
  queryClient.setQueryData<GroupResponse>(['group', groupId], (current) =>
    current && current.unreadCount > remaining ? { ...current, unreadCount: remaining } : undefined,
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
  handleVisibleLatestMessage: (sequence: string) => void;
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
        advanceReadCursor(accessTokenRef.current, groupId, eventSequence),
      (error, groupId) => {
        console.error('advanceReadCursor failed:', error);
        void queryClient.invalidateQueries({ queryKey: ['groups'] });
        void queryClient.invalidateQueries({ queryKey: ['dms'] });
        void queryClient.invalidateQueries({ queryKey: ['group', groupId] });
      },
      { coalesceMs: 150 },
    );
  }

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

  const handleVisibleLatestMessage = useCallback((sequence: string) => {
    if (!canAdvanceReadCursor || hasPendingSends(selectedGroupId) || !selectedGroupId) return;
    if (document.visibilityState !== 'visible') return;
    // An arrival may already be in the cache before React commits the next frame.
    const items = queryClient.getQueryData<MessageTimeline>(['messages', selectedGroupId])?.items;
    if (!items) return;
    let remaining = 0;
    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i]!;
      if (!item.eventSequence || item.isSending || item.sendError) continue;
      if (item.eventSequence === sequence) {
        readCursorCoordinatorRef.current?.observe(selectedGroupId, sequence);
        updateGroupUnread(queryClient, selectedGroupId, remaining);
        return;
      }
      remaining++;
    }
  }, [canAdvanceReadCursor, queryClient, selectedGroupId]);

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
    const flushHidden = () => {
      if (document.visibilityState === 'hidden') readCursorCoordinatorRef.current?.flush();
    };
    document.addEventListener('visibilitychange', flushHidden);
    return () => {
      document.removeEventListener('visibilitychange', flushHidden);
      readCursorCoordinatorRef.current?.flush();
    };
  }, [selectedGroupId]);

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

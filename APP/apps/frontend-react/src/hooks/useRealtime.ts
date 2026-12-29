import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { parseRealtimeEvent } from '@sekerchat/contracts';
import { createRealtimeUrl } from '../lib/api-core';
import type { GroupResponse, GroupMessagePreview } from '../lib/groups-api';
import type { MessageListResponse, MessageResponse } from '../lib/messages-files-api';
import {
  receiveCreatedMessage,
  patchTimelineMessage,
  type MessageTimeline,
} from '../lib/message-timeline';
import { RealtimeRefreshQueue } from '../lib/realtime-refresh-queue';
import { SubscriptionViewRefresh } from '../lib/subscription-refresh';
import { hasPendingSends } from './localMessageTracker';

const REALTIME_UNAUTHORIZED_CLOSE_CODE = 4401;
const RECENT_REALTIME_EVENT_LIMIT = 2_000;
/** Activity is shown per day, so a burst of messages may share one refresh. */
const ACTIVITY_REFRESH_DELAY_MS = 30_000;

export interface MessageCreatedEvent {
  groupId: string;
  messageId: string;
  senderId: string;
  messageType: string;
  mentionedUserIds: string[];
  replySenderId?: string;
  senderName?: string;
  text?: string;
}

function notificationMessage(groupId: string, message: MessageResponse): MessageCreatedEvent {
  return {
    groupId,
    messageId: message.id,
    senderId: message.senderId,
    messageType: message.type,
    mentionedUserIds: message.mentionedUserIds,
    replySenderId: message.replyTo?.senderId,
    senderName: message.sender?.displayName ?? message.sender?.email,
    text: message.text?.slice(0, 80),
  };
}

function patchGroupList(
  current: GroupResponse[] | undefined,
  groupId: string,
  patch: (group: GroupResponse) => GroupResponse,
): GroupResponse[] | undefined {
  if (!current?.some((group) => group.id === groupId)) return current;
  return current.map((group) => (group.id === groupId ? patch(group) : group));
}

function buildLatestMessage(payload: MessageResponse | undefined): GroupMessagePreview | null {
  if (!payload || payload.type === 'system') {
    return null;
  }

  return {
    text: payload.text,
    senderId: payload.senderId,
    type: payload.type === 'text' ? 'TEXT' : payload.type === 'image' ? 'IMAGE' : 'FILE',
  };
}

function patchPresenceInGroup(
  group: GroupResponse,
  payload: { userId: string; online: boolean; isDnd: boolean },
): GroupResponse {
  // Summary list entries deliberately carry no member array; only the selected
  // group's detail has members to patch.
  if (group.members.length === 0) return group;
  return {
    ...group,
    members: group.members.map((member) =>
      member.userId === payload.userId
        ? { ...member, isOnline: payload.online, isDnd: payload.online && payload.isDnd }
        : member,
    ),
  };
}

function patchReadCursorInMessages(
  current: MessageListResponse | undefined,
  payload: { userId: string; lastReadEventSequence: string },
): MessageListResponse | undefined {
  if (!current) return undefined;
  const cursor = BigInt(payload.lastReadEventSequence);
  let items: MessageResponse[] | undefined;
  for (let index = 0; index < current.items.length; index++) {
    const message = current.items[index]!;
    const receipt = message.readReceipt;
    if (!receipt?.unreadCount || !message.eventSequence || BigInt(message.eventSequence) > cursor) {
      continue;
    }
    const member = receipt.unreadBy.find((candidate) => candidate.userId === payload.userId);
    if (!member) continue;
    items ??= current.items.slice();
    items[index] = {
      ...message,
      readReceipt: {
        ...receipt,
        readCount: receipt.readCount + 1,
        unreadCount: receipt.unreadCount - 1,
        readBy: [...receipt.readBy, member],
        unreadBy: receipt.unreadBy.filter((candidate) => candidate.userId !== payload.userId),
      },
    };
  }
  // Returning undefined from a Query updater skips the write and preserves HTTP freshness.
  return items ? { ...current, items } : undefined;
}

export function useRealtime(
  accessToken: string,
  selectedGroupId: string,
  currentUserId: string,
  onMessageCreated?: (data: MessageCreatedEvent) => void,
  onPresenceChanged?: (event: { userId: string; online: boolean; isDnd: boolean }) => void,
  onRecovered?: () => void,
  onConnection?: (state: 'online' | 'offline' | 'expired') => void,
) {
  const queryClient = useQueryClient();
  const selectedGroupRef = useRef(selectedGroupId);
  selectedGroupRef.current = selectedGroupId;
  const callbackRef = useRef(onMessageCreated);
  callbackRef.current = onMessageCreated;
  const presenceRef = useRef(onPresenceChanged);
  presenceRef.current = onPresenceChanged;
  const connectionRef = useRef(onConnection);
  connectionRef.current = onConnection;
  const recoveredRef = useRef(onRecovered);
  recoveredRef.current = onRecovered;

  useEffect(() => {
    const url = createRealtimeUrl();
    let socket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout>;
    let stopped = false;
    let hasOpened = false;
    let reconnectAttempt = 0;
    const viewRefresh = new SubscriptionViewRefresh(queryClient, accessToken);
    const pendingViewChanges = new Set<string>();
    const refreshQueue = new RealtimeRefreshQueue(
      queryClient,
      () => document.visibilityState === 'visible',
    );
    // A hidden desktop window still owns tray counts. Keep only its two lists live.
    const listRefresh = connectionRef.current
      ? new RealtimeRefreshQueue(queryClient, () => true)
      : refreshQueue;
    const invalidate = (filters: Parameters<typeof queryClient.invalidateQueries>[0]) => {
      const key = filters?.queryKey?.[0];
      return (key === 'groups' || key === 'dms' ? listRefresh : refreshQueue).invalidate(
        filters ?? {},
      );
    };
    const refreshViews = (postId: string) => {
      if (document.visibilityState !== 'visible') {
        pendingViewChanges.add(postId);
        return;
      }
      void viewRefresh.refresh(postId).catch(() => {
        // Keep the old snapshot and retry on the next visible reconciliation.
        if (!stopped) pendingViewChanges.add(postId);
      });
    };
    const reconcileVisible = () => {
      if (document.visibilityState !== 'visible') return;
      refreshQueue.flush();
      for (const postId of pendingViewChanges) {
        pendingViewChanges.delete(postId);
        refreshViews(postId);
      }
    };
    document.addEventListener('visibilitychange', reconcileVisible);
    window.addEventListener('online', reconcileVisible);
    const retryViewChanges = window.setInterval(reconcileVisible, 60_000);

    const loggedContractErrors = new Set<string>();
    const recentEventIds = new Set<string>();

    function markEventAsProcessed(eventId: string): boolean {
      if (recentEventIds.has(eventId)) return false;
      recentEventIds.add(eventId);
      if (recentEventIds.size > RECENT_REALTIME_EVENT_LIMIT) {
        const oldestEventId = recentEventIds.values().next().value;
        if (oldestEventId) recentEventIds.delete(oldestEventId);
      }
      return true;
    }

    function recoverFromContractError(kind: string, reason: string) {
      if (!loggedContractErrors.has(kind)) {
        loggedContractErrors.add(kind);
        console.error('[realtime] rejected event', { kind, reason });
      }
      if (selectedGroupRef.current) {
        invalidate({ queryKey: ['messages', selectedGroupRef.current] });
        invalidate({ queryKey: ['group', selectedGroupRef.current] });
        invalidate({ queryKey: ['work-state', selectedGroupRef.current] });
        invalidate({ queryKey: ['artifacts', selectedGroupRef.current] });
        invalidate({ queryKey: ['tasks', selectedGroupRef.current] });
        invalidate({ queryKey: ['group-message-activity', selectedGroupRef.current] });
      }
      invalidate({ queryKey: ['groups'] });
      invalidate({ queryKey: ['dms'] });
      invalidate({ queryKey: ['server-directory'] });
      invalidate({ queryKey: ['subscriptions'] });
      invalidate({ queryKey: ['subscription-summary'] });
    }

    function reconcileDesktopList(groupId: string, reason: 'created' | 'read') {
      if (!connectionRef.current) return;
      const lists = ['groups', 'dms'];
      for (const key of lists) {
        const group = queryClient
          .getQueryData<GroupResponse[]>([key])
          ?.find((item) => item.id === groupId);
        if (!group) continue;
        // Another device can advance just part of our cursor. An in-flight list read
        // can also race the local increment, so reconcile once after that read settles.
        if (
          (reason === 'read' && group.unreadCount > 0) ||
          queryClient.getQueryState([key])?.fetchStatus === 'fetching'
        ) {
          listRefresh.schedule({ queryKey: [key] }, 300);
        }
        return;
      }
      // A first message can precede membership details, including a newly created DM.
      if (reason === 'created') {
        for (const key of lists) listRefresh.schedule({ queryKey: [key] }, 150);
      }
    }

    function connect() {
      if (stopped) return;
      socket = new WebSocket(url);

      socket.addEventListener('open', () => {
        if (stopped) return;
        connectionRef.current?.('online');
        reconnectAttempt = 0;
        console.log('[realtime] connected');
        if (!hasOpened) {
          hasOpened = true;
          return;
        }

        // Backfill data missed during reconnects without duplicating initial page loads.
        if (selectedGroupRef.current) {
          invalidate({ queryKey: ['messages', selectedGroupRef.current] });
          invalidate({ queryKey: ['group', selectedGroupRef.current] });
          invalidate({ queryKey: ['work-state', selectedGroupRef.current] });
          invalidate({ queryKey: ['artifacts', selectedGroupRef.current] });
          invalidate({ queryKey: ['tasks', selectedGroupRef.current] });
          invalidate({ queryKey: ['group-message-activity', selectedGroupRef.current] });
        }
        invalidate({ queryKey: ['groups'] });
        invalidate({ queryKey: ['dms'] });
        invalidate({ queryKey: ['server-directory'] });
        invalidate({ queryKey: ['subscriptions'] });
        invalidate({ queryKey: ['subscription-summary'] });
        recoveredRef.current?.();
      });

      socket.addEventListener('message', (event) => {
        if (stopped) return;
        try {
          const parsed = parseRealtimeEvent(JSON.parse(event.data as string));
          if (!parsed.success) {
            recoverFromContractError(parsed.kind, parsed.reason);
            return;
          }
          const data = parsed.data;
          const deliveryKey =
            data.type === 'message.created.v1'
              ? JSON.stringify([data.groupId, data.payload.id])
              : data.eventId;
          if (!markEventAsProcessed(deliveryKey)) return;
          if (data.type === 'message.created.v1') {
            const messagePayload = data.payload as unknown as MessageResponse;
            const messageKey = ['messages', data.groupId];
            // At-least-once delivery may replay a created event. The row merge is
            // idempotent, but unread counts and notification sounds are not.
            const isKnownMessage =
              queryClient
                .getQueryData<MessageTimeline>(messageKey)
                ?.items.some((item) => item.id === messagePayload.id) ?? false;
            reconcileDesktopList(data.groupId, 'created');
            const nextGroupPatch = (group: GroupResponse) => ({
              ...group,
              latestMessage: buildLatestMessage(messagePayload) ?? group.latestMessage,
              updatedAt: data.occurredAt,
              unreadCount: isKnownMessage
                ? group.unreadCount
                : messagePayload.senderId === currentUserId ||
                    (!connectionRef.current && selectedGroupRef.current === data.groupId)
                  ? 0
                  : group.unreadCount + 1,
            });
            queryClient.setQueryData<GroupResponse[]>(['groups'], (current) =>
              patchGroupList(current, data.groupId, nextGroupPatch),
            );
            queryClient.setQueryData<GroupResponse[]>(['dms'], (current) =>
              patchGroupList(current, data.groupId, nextGroupPatch),
            );
            queryClient.setQueryData<GroupResponse>(['group', data.groupId], (current) =>
              current ? nextGroupPatch(current) : current,
            );
            const isInitialReadInFlight =
              queryClient.getQueryState(messageKey)?.fetchStatus === 'fetching';
            queryClient.setQueryData<MessageTimeline>(messageKey, (current) => {
              // Preserve events racing the first HTTP read, without treating them as a full page.
              const timeline =
                current ??
                (isInitialReadInFlight
                  ? { groupId: data.groupId, items: [], isPartial: true as const }
                  : undefined);
              return receiveCreatedMessage(timeline, data.groupId, messagePayload);
            });
            // A day-granularity calendar does not need a full-history aggregate
            // per message; one trailing read per window is enough.
            refreshQueue.schedule(
              { queryKey: ['group-message-activity', data.groupId] },
              ACTIVITY_REFRESH_DELAY_MS,
            );
            if (messagePayload.type === 'system') {
              invalidate({ queryKey: ['artifacts', data.groupId] });
            }
            if (isKnownMessage) return;
            callbackRef.current?.(notificationMessage(data.groupId, messagePayload));
          }
          if (data.type === 'message.updated.v1') {
            const updated = data.payload as unknown as MessageResponse;
            queryClient.setQueryData<MessageListResponse>(['messages', data.groupId], (current) =>
              patchTimelineMessage(current, data.groupId, updated),
            );
            // DM previews carry no message ID. Reconcile them with the server on a recall.
            if (
              updated.revokedAt &&
              queryClient
                .getQueryData<GroupResponse[]>(['dms'])
                ?.some((group) => group.id === data.groupId)
            ) {
              invalidate({ queryKey: ['dms'] });
            }
            refreshQueue.schedule(
              { queryKey: ['group-message-activity', data.groupId] },
              ACTIVITY_REFRESH_DELAY_MS,
            );
          }
          if (data.type === 'message.read-cursor.changed.v1') {
            if (data.payload.userId === currentUserId) reconcileDesktopList(data.groupId, 'read');
            queryClient.setQueryData<MessageListResponse>(['messages', data.groupId], (current) =>
              patchReadCursorInMessages(current, data.payload),
            );
          }
          if (data.type === 'server.visibility.changed.v1') {
            invalidate({ queryKey: ['server-directory'] });
            invalidate({ queryKey: ['groups'] });
            return;
          }
          if (data.type === 'group.updated.v1') {
            if (data.payload?.reason === 'file_share_updated') {
              invalidate({ queryKey: ['messages', data.groupId] });
              return;
            }
            if (data.payload?.reason === 'read_receipt_updated') {
              if (data.payload?.actorUserId === currentUserId) {
                queryClient.setQueryData<GroupResponse[]>(['groups'], (current) =>
                  patchGroupList(current, data.groupId, (group) => ({
                    ...group,
                    unreadCount: 0,
                  })),
                );
                queryClient.setQueryData<GroupResponse[]>(['dms'], (current) =>
                  patchGroupList(current, data.groupId, (group) => ({
                    ...group,
                    unreadCount: 0,
                  })),
                );
                queryClient.setQueryData<GroupResponse>(['group', data.groupId], (current) =>
                  current ? { ...current, unreadCount: 0 } : current,
                );
              }
              if (!hasPendingSends(data.groupId)) {
                invalidate({ queryKey: ['messages', data.groupId] });
              }
              return;
            }
            invalidate({ queryKey: ['groups'] });
            invalidate({ queryKey: ['dms'] });
            invalidate({ queryKey: ['group', data.groupId] });
            invalidate({ queryKey: ['work-state', data.groupId] });
            invalidate({ queryKey: ['artifacts', data.groupId] });
          }
          if (
            data.type === 'task.created.v1' ||
            data.type === 'task.updated.v1' ||
            data.type === 'task.deleted.v1'
          ) {
            invalidate({ queryKey: ['tasks', data.groupId] });
          }
          if (data.type === 'presence.changed.v1') {
            queryClient.setQueryData<GroupResponse[]>(['groups'], (current) =>
              current?.map((group) => patchPresenceInGroup(group, data.payload)),
            );
            queryClient.setQueryData<GroupResponse[]>(['dms'], (current) =>
              current?.map((group) => patchPresenceInGroup(group, data.payload)),
            );
            if (selectedGroupRef.current)
              queryClient.setQueryData<GroupResponse>(
                ['group', selectedGroupRef.current],
                (current) => (current ? patchPresenceInGroup(current, data.payload) : current),
              );
            presenceRef.current?.(data.payload);
          }
          if (data.type === 'subscription.changed.v1') {
            if (data.payload.reason === 'viewed' || data.payload.reason === 'confirmed') {
              refreshViews(data.payload.postId);
              return;
            }
            invalidate({ queryKey: ['subscriptions'] });
            invalidate({ queryKey: ['subscription-summary'] });
          }
          if (data.type === 'album.changed.v1') {
            // The album page decides when to refresh (top of scroll) so a burst
            // of uploads never forces a multi-page refetch per event.
            queryClient.setQueryData<{ hasUpdates: boolean; revision?: string }>(
              ['album', 'update-status'],
              (current) => ({
                ...(current ?? { hasUpdates: false }),
                hasUpdates: true,
                revision: data.payload.revision,
              }),
            );
          }
        } catch {
          recoverFromContractError('invalid_json', 'event is not valid JSON');
        }
      });

      socket.addEventListener('close', (event) => {
        if (stopped) return;
        connectionRef.current?.(
          event.code === REALTIME_UNAUTHORIZED_CLOSE_CODE ? 'expired' : 'offline',
        );
        if (event.code === REALTIME_UNAUTHORIZED_CLOSE_CODE) {
          console.error('[realtime] unauthorized, not reconnecting');
          return;
        }

        const delay = Math.min(30_000, 3_000 * 2 ** Math.min(reconnectAttempt++, 4));
        console.log(`[realtime] disconnected (code ${event.code}), reconnecting in ${delay}ms`);
        reconnectTimer = setTimeout(connect, delay);
      });

      socket.addEventListener('error', () => {
        console.log('[realtime] error, closing');
        socket?.close();
      });
    }

    connect();

    return () => {
      stopped = true;
      if (listRefresh !== refreshQueue) listRefresh.dispose();
      refreshQueue.dispose();
      viewRefresh.dispose();
      document.removeEventListener('visibilitychange', reconcileVisible);
      window.removeEventListener('online', reconcileVisible);
      window.clearInterval(retryViewChanges);
      clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [currentUserId, queryClient]);
}

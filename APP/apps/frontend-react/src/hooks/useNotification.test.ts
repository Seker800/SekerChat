import { renderHook } from '@testing-library/react';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { actionFeedback } from '../utils/actionFeedback';
import { useNotification } from './useNotification';
import type { GroupResponse } from '../lib/groups-api';

const playSound = vi.fn();

vi.mock('../utils/sound', () => ({
  logSoundDebug: () => {},
  playSound: (cue: string) => playSound(cue),
}));

const groups: GroupResponse[] = [
  {
    id: 'group-1',
    name: 'General',
    category: '研发',
    serverId: null,
    server: null,
    isDM: false,
    latestMessage: null,
    serverAvatarUrl: null,
    workState: null,
    artifactConfirmation: {
      isConfirmed: false,
      confirmedAt: null,
      confirmedByUserId: null,
      confirmedByDisplayName: null,
    },
    archivedAt: null,
    createdAt: '2026-05-01T00:00:00.000Z',
    updatedAt: '2026-05-01T00:00:00.000Z',
    createdById: 'user-1',
    currentUserRole: 'ADMIN',
    unreadCount: 0,
    memberCount: 1,
    members: [],
  },
];

describe('useNotification', () => {
  it('routes DMs and prioritizes mentions without repeating a live arrival on refresh', () => {
    const dm = { ...groups[0], isDM: true };
    const { result, rerender } = renderHook(
      (group) => useNotification('u', false, [group], '', vi.fn()),
      { initialProps: dm },
    );
    const event = { groupId: dm.id, messageId: 'm', senderId: 'other', messageType: 'text', mentionedUserIds: [] };
    result.current.handleRealtimeRecovered();
    result.current.handleMessageCreated(event);
    rerender({ ...dm, unreadCount: 1 });
    result.current.handleMessageCreated({ ...event, messageId: 'n', mentionedUserIds: ['u'] });
    expect(playSound.mock.calls).toEqual([['direct'], ['mention']]);
    result.current.handleRealtimeRecovered();
    rerender({ ...dm, unreadCount: 3 });
    expect(playSound).toHaveBeenLastCalledWith('direct');
  });

  it('respects DND, channel mute and unmount for action feedback', () => {
    const { rerender, unmount } = renderHook(
      (dnd) => useNotification('u', dnd, [{ ...groups[0], notificationsMuted: true }], 'group-1', vi.fn()),
      { initialProps: true },
    );
    actionFeedback('checkIn');
    rerender(false);
    actionFeedback('upload', 'group-1');
    actionFeedback('error');
    actionFeedback('upload', 'other');
    actionFeedback('checkIn');
    unmount();
    actionFeedback('upload');
    expect(playSound.mock.calls).toEqual([['upload'], ['checkIn']]);
  });

  it('hands permitted desktop messages to just one sound owner', () => {
    const notify = vi.fn(() => true);
    Object.defineProperty(window, 'sekerDesktop', {
      configurable: true,
      value: { version: 1, notify },
    });
    try {
      const { result, rerender } = renderHook(
        ({ dnd, muted }) =>
          useNotification(
            'user-1',
            dnd,
            [{ ...groups[0], notificationsMuted: muted }],
            '',
            vi.fn(),
          ),
        { initialProps: { dnd: false, muted: false } },
      );
      const message = {
        groupId: 'group-1',
        messageId: 'new',
        senderId: 'user-2',
        messageType: 'text',
        mentionedUserIds: ['user-1'],
      };
      result.current.handleMessageCreated(message);
      result.current.handleMessageCreated({ ...message, senderId: 'user-1' });
      rerender({ dnd: true, muted: false });
      result.current.handleMessageCreated(message);
      rerender({ dnd: false, muted: true });
      result.current.handleMessageCreated(message);
      expect(notify).toHaveBeenCalledTimes(1);
      expect(playSound).not.toHaveBeenCalledWith('message');
      expect(playSound).not.toHaveBeenCalledWith('mention');
    } finally {
      Reflect.deleteProperty(window, 'sekerDesktop');
    }
  });

  it('muting suppresses ordinary and mention sounds, and unmuting immediately restores sound', () => {
    const { result, rerender } = renderHook(
      ({ muted }) =>
        useNotification(
          'user-1',
          false,
          [{ ...groups[0], notificationsMuted: muted }],
          'group-1',
          vi.fn(),
        ),
      { initialProps: { muted: true } },
    );
    const message = {
      groupId: 'group-1',
      messageId: 'm',
      senderId: 'user-2',
      messageType: 'text',
      mentionedUserIds: ['user-1'],
    };
    result.current.handleMessageCreated(message);
    result.current.handleMessageCreated({ ...message, mentionedUserIds: [] });
    expect(playSound).not.toHaveBeenCalledWith('message');
    expect(playSound).not.toHaveBeenCalledWith('mention');
    rerender({ muted: false });
    result.current.handleMessageCreated(message);
    expect(playSound).toHaveBeenCalledTimes(1);
    expect(playSound).toHaveBeenLastCalledWith('mention');
  });

  it('catch-up ignores muted groups while preserving notifications for other groups', () => {
    const initial = [
      { ...groups[0], notificationsMuted: true },
      { ...groups[0], id: 'other', notificationsMuted: false },
    ];
    const { result, rerender } = renderHook(
      ({ nextGroups }) => useNotification('user-1', false, nextGroups, '', vi.fn()),
      { initialProps: { nextGroups: initial } },
    );
    act(() => result.current.handleRealtimeRecovered());
    rerender({ nextGroups: [{ ...initial[0], unreadCount: 4 }, initial[1]] });
    expect(playSound).not.toHaveBeenCalledWith('message');
    act(() => result.current.handleRealtimeRecovered());
    rerender({
      nextGroups: [
        { ...initial[0], unreadCount: 5 },
        { ...initial[1], unreadCount: 1 },
      ],
    });
    expect(playSound).toHaveBeenCalledTimes(1);
    expect(playSound).toHaveBeenLastCalledWith('message');
    result.current.handleMessageCreated({
      groupId: 'other',
      messageId: 'm',
      senderId: 'user-2',
      messageType: 'text',
      mentionedUserIds: [],
    });
    expect(playSound).toHaveBeenCalledTimes(2);
    expect(playSound).toHaveBeenLastCalledWith('message');
  });
  afterEach(() => {
    playSound.mockReset();
  });

  it('skips sound when dnd is enabled', () => {
    const { result } = renderHook(() =>
      useNotification('user-1', true, groups, 'group-1', vi.fn()),
    );

    result.current.handleMessageCreated({
      groupId: 'group-1',
      messageId: 'message-1',
      senderId: 'user-2',
      messageType: 'text',
      mentionedUserIds: [],
    });

    expect(playSound).not.toHaveBeenCalledWith('message');
    expect(playSound).not.toHaveBeenCalledWith('mention');
  });

  it('skips sound for own messages', () => {
    const { result } = renderHook(() =>
      useNotification('user-1', false, groups, 'group-1', vi.fn()),
    );

    result.current.handleMessageCreated({
      groupId: 'group-1',
      messageId: 'message-1',
      senderId: 'user-1',
      messageType: 'text',
      mentionedUserIds: ['user-1'],
    });

    expect(playSound).not.toHaveBeenCalledWith('message');
    expect(playSound).not.toHaveBeenCalledWith('mention');
  });

  it('plays mention sound for mentions from other users', () => {
    const { result } = renderHook(() =>
      useNotification('user-1', false, groups, 'group-1', vi.fn()),
    );

    result.current.handleMessageCreated({
      groupId: 'group-1',
      messageId: 'message-1',
      senderId: 'user-2',
      messageType: 'text',
      mentionedUserIds: ['user-1'],
    });

    expect(playSound).toHaveBeenCalledTimes(1);
    expect(playSound).toHaveBeenLastCalledWith('mention');
    expect(playSound).not.toHaveBeenCalledWith('message');
  });

  it('plays regular message sound for ordinary incoming messages', () => {
    const { result } = renderHook(() =>
      useNotification('user-1', false, groups, 'group-1', vi.fn()),
    );

    result.current.handleMessageCreated({
      groupId: 'group-1',
      messageId: 'message-1',
      senderId: 'user-2',
      messageType: 'text',
      mentionedUserIds: [],
    });

    expect(playSound).toHaveBeenCalledTimes(1);
    expect(playSound).toHaveBeenLastCalledWith('message');
    expect(playSound).not.toHaveBeenCalledWith('mention');
  });

  it('plays a catch-up sound when unread count increases after reconnect', () => {
    const refreshConversationList = vi.fn();
    const { result, rerender } = renderHook(
      ({ nextGroups }) =>
        useNotification('user-1', false, nextGroups, 'group-1', refreshConversationList),
      {
        initialProps: {
          nextGroups: groups,
        },
      },
    );

    act(() => {
      result.current.handleRealtimeRecovered();
    });

    rerender({
      nextGroups: [
        {
          ...groups[0],
          unreadCount: 1,
        },
      ],
    });

    expect(playSound).toHaveBeenCalledTimes(1);
    expect(playSound).toHaveBeenLastCalledWith('message');
    expect(playSound).not.toHaveBeenCalledWith('mention');
  });

  it('skips catch-up sound when unread count does not increase', () => {
    const { result, rerender } = renderHook(
      ({ nextGroups }) => useNotification('user-1', false, nextGroups, 'group-1', vi.fn()),
      {
        initialProps: {
          nextGroups: [
            {
              ...groups[0],
              unreadCount: 1,
            },
          ],
        },
      },
    );

    act(() => {
      result.current.handleRealtimeRecovered();
    });

    rerender({
      nextGroups: [
        {
          ...groups[0],
          unreadCount: 1,
        },
      ],
    });

    expect(playSound).not.toHaveBeenCalledWith('message');
    expect(playSound).not.toHaveBeenCalledWith('mention');
  });
});

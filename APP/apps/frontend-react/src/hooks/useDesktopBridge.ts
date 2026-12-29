import { useEffect, useLayoutEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import type { CurrentUserResponse } from '../lib/auth-api';
import type { GroupResponse } from '../lib/groups-api';
import type { MessageCreatedEvent } from './useRealtime';

interface DesktopBridge {
  version: 1;
  attach(userId: string, navigate: (path: string) => void): () => void;
  connection(userId: string, state: 'online' | 'offline' | 'expired'): void;
  snapshot(
    user: Pick<CurrentUserResponse, 'id' | 'email' | 'displayName'>,
    isDnd: boolean,
    groups: Pick<
      GroupResponse,
      'id' | 'name' | 'isDM' | 'updatedAt' | 'unreadCount' | 'notificationsMuted'
    >[],
  ): void;
  notify(userId: string, message: MessageCreatedEvent): boolean;
}

export function desktopBridge(): DesktopBridge | undefined {
  if (typeof window === 'undefined') return;
  const bridge = (window as Window & { sekerDesktop?: DesktopBridge }).sekerDesktop;
  return bridge?.version === 1 ? bridge : undefined;
}

export function useDesktopBridge(
  user: CurrentUserResponse,
  isDnd: boolean,
  groups: GroupResponse[],
  ready: boolean,
) {
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const bridge = desktopBridge();
  useLayoutEffect(
    () => bridge?.attach(user.id, (path) => void navigateRef.current(path)),
    [bridge, user.id],
  );

  useEffect(() => {
    if (!bridge || !ready) return;
    const { id, email, displayName } = user;
    bridge.snapshot(
      { id, email, displayName },
      isDnd,
      groups.map(({ id, name, isDM, updatedAt, unreadCount, notificationsMuted }) => ({
        id,
        name,
        isDM,
        updatedAt,
        unreadCount,
        notificationsMuted,
      })),
    );
  }, [bridge, user, ready, groups, isDnd]);

  return bridge && ((state: 'online' | 'offline' | 'expired') => bridge.connection(user.id, state));
}

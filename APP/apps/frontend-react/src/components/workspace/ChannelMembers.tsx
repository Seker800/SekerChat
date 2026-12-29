import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useTranslation } from 'react-i18next';
import type { GroupResponse } from '../../lib/groups-api';
import { userDisplayName } from '../../lib/users-api';
import { Avatar } from '../shared/Avatar';
import styles from './RightSidebar.module.css';

type Members = GroupResponse['members'];
interface Props {
  scrollRef: RefObject<HTMLDivElement | null>;
  members: Members;
  currentUserId: string;
  accessToken?: string;
  canRemove: (member: Members[number]) => boolean;
  pendingDmUserId: string;
  onMenu: (menu: { memberUserId: string; x: number; y: number }) => void;
  onStartDM: (id: string) => void;
  onLeaveGroup?: () => void;
  onRequestRemoveMember: (id: string) => void;
}

export function ChannelMembers({
  scrollRef,
  members,
  currentUserId,
  accessToken,
  canRemove,
  pendingDmUserId,
  onMenu,
  onStartDM,
  onLeaveGroup,
  onRequestRemoveMember,
}: Props) {
  const { t } = useTranslation();
  const list = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState(0);
  const virtual = members.length > 100;
  // Large rosters retain vertical virtualization in the bounded member area.
  useLayoutEffect(() => {
    const parent = scrollRef.current;
    const element = list.current;
    if (!virtual || !parent || !element) return;
    const measure = () =>
      setOffset(
        element.getBoundingClientRect().top - parent.getBoundingClientRect().top + parent.scrollTop,
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    for (const child of parent.children) observer.observe(child);
    return () => observer.disconnect();
  }, [scrollRef, virtual]);

  const getKey = useCallback((index: number) => members[index]?.userId ?? index, [members]);
  const virtualizer = useVirtualizer({
    count: members.length,
    getScrollElement: () => scrollRef.current,
    getItemKey: getKey,
    estimateSize: () => 44,
    gap: 2,
    scrollMargin: offset,
    overscan: 8,
    enabled: virtual,
  });

  function renderMember(member: Members[number], index: number, style?: CSSProperties) {
    const label = member.userId === currentUserId ? t('rightSidebar.you') : userDisplayName(member);
    return (
      <div
        key={member.userId}
        role="listitem"
        aria-posinset={index + 1}
        aria-setsize={members.length}
        style={style}
        title={label}
        className={styles.member}
        onContextMenu={(event) => {
          event.preventDefault();
          onMenu({ memberUserId: member.userId, x: event.clientX, y: event.clientY });
        }}
      >
        <button
          type="button"
          className={styles.memberAvatar}
          aria-label={label}
          aria-haspopup="menu"
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            onMenu({ memberUserId: member.userId, x: rect.left, y: rect.bottom });
          }}
        >
          <Avatar
            avatarUrl={member.avatarUrl}
            name={label}
            size={32}
            accessToken={accessToken}
            isOnline={member.isOnline}
            isDnd={member.isDnd}
          />
        </button>
        <span className={styles.memberName}>{label}</span>
        {member.userId !== currentUserId ? (
          <button
            className={styles.dmBtn}
            type="button"
            disabled={pendingDmUserId === member.userId}
            onClick={(e) => {
              e.stopPropagation();
              void onStartDM(member.userId);
            }}
          >
            {pendingDmUserId === member.userId ? '...' : t('rightSidebar.dm')}
          </button>
        ) : null}
        {member.userId === currentUserId ? (
          <button
            className={styles.removeBtn}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onLeaveGroup?.();
            }}
            title={t('rightSidebar.leave')}
          >
            ✕
          </button>
        ) : canRemove(member) ? (
          <button
            className={styles.removeBtn}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRequestRemoveMember(member.userId);
            }}
            title={t('rightSidebar.remove')}
          >
            ✕
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div
      ref={list}
      role="list"
      className={virtual ? styles.virtualList : styles.memberList}
      style={virtual ? { position: 'relative', height: virtualizer.getTotalSize() } : undefined}
    >
      {virtual
        ? virtualizer.getVirtualItems().map(({ index, start, size }) => {
            const member = members[index];
            return (
              member &&
              renderMember(member, index, {
                position: 'absolute',
                top: start - offset,
                height: size,
              })
            );
          })
        : members.map((member, index) => renderMember(member, index))}
    </div>
  );
}

import { useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { MessageResponse } from '../../lib/messages-files-api';
import type { MessageListNavigation } from './MessageList';

const DWELL_MS = 2_000;

interface Options {
  streamRef: RefObject<HTMLElement | null>;
  navigationRef: RefObject<MessageListNavigation | null>;
  messages: MessageResponse[];
  unreadCount: number;
  suspended: boolean;
  hasMore?: boolean;
  loadingOlder?: boolean;
  loadOlder?: () => void | Promise<boolean>;
  browseUnread: () => void;
  onRead?: (sequence: string) => void;
}

// The pane is keyed by conversation. The divider belongs to this visit, not the live badge.
export function useUnreadReading({
  streamRef,
  navigationRef,
  messages,
  unreadCount,
  suspended,
  hasMore,
  loadingOlder,
  loadOlder,
  browseUnread,
  onRead,
}: Options) {
  const confirmed = useMemo(
    () => messages.filter((item) => item.eventSequence && !item.isSending && !item.sendError),
    [messages],
  );
  const [divider, setDivider] = useState<{ id: string; count: number }>();
  const [jump, setJump] = useState<{ id: string; up: boolean }>();
  const entered = useRef(false);
  const attemptedPage = useRef<string | undefined>(undefined);
  const since = useRef(new Map<string, number>());
  const seen = useRef(new Set<string>());
  const lastReport = useRef<string | undefined>(undefined);
  const missing = unreadCount > confirmed.length && Boolean(hasMore);
  const first = Math.max(0, confirmed.length - Math.max(1, unreadCount));
  const firstId = confirmed[first]?.id;

  const jumpTo = useCallback(
    (id: string) => {
      const root = streamRef.current;
      if (!root) return;
      browseUnread();
      if (navigationRef.current?.jumpToMessage(id, 'start')) return;
      const row = Array.from(root.querySelectorAll<HTMLElement>('[data-message-id]')).find(
        (node) => node.dataset.messageId === id,
      );
      if (!row) return;
      const previous = row.previousElementSibling;
      const anchor = previous?.hasAttribute('data-unread-divider') ? previous : row;
      root.scrollTop += anchor.getBoundingClientRect().top - root.getBoundingClientRect().top - 8;
    },
    [browseUnread, navigationRef, streamRef],
  );

  useLayoutEffect(() => {
    if (suspended || !firstId) return;
    if (missing) {
      // One request per boundary. A failed request remains available through manual history loading.
      if (!loadingOlder && attemptedPage.current !== firstId) {
        attemptedPage.current = firstId;
        void loadOlder?.();
      }
      return;
    }
    if (unreadCount && !divider) {
      setDivider({ id: firstId, count: unreadCount });
      return;
    }
    if (!entered.current) {
      entered.current = true;
      if (unreadCount) jumpTo(firstId);
    }
  }, [divider, firstId, jumpTo, loadOlder, loadingOlder, missing, suspended, unreadCount]);

  useLayoutEffect(() => {
    const root = streamRef.current;
    const starts = since.current;
    const qualified = seen.current;
    if (!root || suspended || missing || !firstId || !onRead) {
      starts.clear();
      return;
    }
    const positions = new Map<string, number>();
    for (let i = first; i < confirmed.length; i++) positions.set(confirmed[i]!.id, i);
    for (const id of qualified) if (!positions.has(id)) qualified.delete(id);
    let timer: number | undefined;
    let frame = 0;
    let focused = document.hasFocus();

    function pause() {
      starts.clear();
      window.clearTimeout(timer);
    }
    function measure() {
      window.clearTimeout(timer);
      if (!root || !focused || document.visibilityState !== 'visible' || !document.hasFocus()) {
        pause();
        return;
      }
      const bounds = root.getBoundingClientRect();
      const top = Math.max(0, bounds.top);
      const bottom = Math.min(window.innerHeight, bounds.bottom);
      const now = performance.now();
      const visible = new Set<string>();
      let lastVisible = -1;
      let next = Infinity;
      for (const node of root.querySelectorAll<HTMLElement>('[data-message-id]')) {
        const id = node.dataset.messageId!;
        const index = positions.get(id);
        if (index === undefined) continue;
        const rect = node.getBoundingClientRect();
        const overlap = Math.min(bottom, rect.bottom) - Math.max(top, rect.top);
        // Tall messages can exceed one screen. Tiny clipped edges never count.
        if (
          !rect.width ||
          !rect.height ||
          overlap <= 0 ||
          overlap < Math.min(rect.height, bottom - top) / 2
        )
          continue;
        const x =
          Math.max(0, rect.left) + (Math.min(innerWidth, rect.right) - Math.max(0, rect.left)) / 2;
        const y = Math.max(top, rect.top) + overlap / 2;
        if (!node.contains(document.elementFromPoint(x, y))) continue;
        visible.add(id);
        lastVisible = index;
        if (qualified.has(id)) continue;
        const start = starts.get(id) ?? now;
        starts.set(id, start);
        if (now - start >= DWELL_MS) qualified.add(id);
        else next = Math.min(next, start + DWELL_MS);
      }
      for (const id of starts.keys()) if (!visible.has(id)) starts.delete(id);
      // A cursor can represent only a contiguous prefix. Never skip a gap after a fast scroll.
      let end = first;
      while (end < confirmed.length && qualified.has(confirmed[end]!.id)) end++;
      if (end > first) {
        const sequence = confirmed[end - 1]!.eventSequence!;
        if (lastReport.current !== sequence) {
          lastReport.current = sequence;
          onRead?.(sequence);
        }
      }
      const target =
        unreadCount && end < confirmed.length && !visible.has(confirmed[end]!.id)
          ? { id: confirmed[end]!.id, up: lastVisible > end }
          : undefined;
      setJump((old) => (old?.id === target?.id && old?.up === target?.up ? old : target));
      if (Number.isFinite(next)) timer = window.setTimeout(measure, Math.ceil(next - now));
    }
    function schedule() {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    }
    function blur() {
      focused = false;
      if (unreadCount > 0) lastReport.current = undefined;
      pause();
    }
    function focus() {
      focused = true;
      schedule();
    }
    function visibility() {
      if (document.hidden) pause();
      else focus();
    }
    const resize = new ResizeObserver(schedule);
    const watchRows = () => {
      resize.disconnect();
      resize.observe(root);
      root.querySelectorAll('[data-message-id]').forEach((node) => resize.observe(node));
      schedule();
    };
    watchRows();
    const rows = new MutationObserver(watchRows);
    rows.observe(root, { childList: true, subtree: true });
    root.addEventListener('scroll', schedule);
    window.addEventListener('blur', blur);
    window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', visibility);
    schedule();
    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
      resize.disconnect();
      rows.disconnect();
      root.removeEventListener('scroll', schedule);
      window.removeEventListener('blur', blur);
      window.removeEventListener('focus', focus);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [confirmed, first, firstId, missing, onRead, streamRef, suspended, unreadCount]);

  return { divider, jump, jumpTo };
}

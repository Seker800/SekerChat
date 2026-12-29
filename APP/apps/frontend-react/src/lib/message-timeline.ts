import type { MessageListResponse, MessageResponse } from './messages-files-api';

/** A local send may exist before the first authoritative HTTP page has loaded. */
export interface MessageTimeline extends MessageListResponse {
  isPartial?: true;
  /** Last HTTP-covered message; live events cannot advance the recovery boundary. */
  latestReadMessageId?: string;
}

function isLocal(message: MessageResponse): boolean {
  return Boolean(message.isSending || message.sendError);
}

/** Decimal sequences are positive integers; length then lexicographic order is numeric order. */
function compareSequences(left: string, right: string): number {
  if (left.length !== right.length) return left.length - right.length;
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareMessages(left: MessageResponse, right: MessageResponse): number {
  if (isLocal(left) || isLocal(right)) return Number(isLocal(left)) - Number(isLocal(right));
  if (left.eventSequence && right.eventSequence) {
    return compareSequences(left.eventSequence, right.eventSequence);
  }
  return Date.parse(left.createdAt) - Date.parse(right.createdAt);
}

interface MergeOptions {
  /**
   * Realtime broadcasts omit the read receipt (it is only meaningful to the sender
   * and travels with the HTTP response), so a realtime update must not erase a
   * receipt the client already holds.
   */
  preserveReceipt?: boolean;
}

function reconcileMessage(
  existing: MessageResponse,
  incoming: MessageResponse,
  options: MergeOptions,
): MessageResponse {
  // Revocations are terminal. A delayed edit, HTTP read or send ACK cannot undo one.
  if (existing.revokedAt && !incoming.revokedAt) return existing;
  const currentRevision = existing.revokedAt ?? existing.editedAt ?? '';
  const incomingRevision = incoming.revokedAt ?? incoming.editedAt ?? '';
  if (!incoming.revokedAt && currentRevision > incomingRevision) return existing;

  const receipt =
    options.preserveReceipt && !incoming.revokedAt && !incoming.readReceipt && existing.readReceipt;
  if (!receipt && !existing.clientKey) return incoming;
  return {
    ...incoming,
    ...(receipt ? { readReceipt: receipt } : {}),
    ...(existing.clientKey ? { clientKey: existing.clientKey } : {}),
  };
}

function mergeItems(
  current: MessageResponse[],
  incoming: MessageResponse[],
  options: MergeOptions = {},
): MessageResponse[] {
  const items = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) {
    const existing = items.get(message.id);
    items.set(message.id, existing ? reconcileMessage(existing, message, options) : message);
  }
  // Quotes are snapshots. An older HTTP page may still contain a revoked preview.
  for (const item of items.values()) {
    if (item.replyTo && items.get(item.replyTo.id)?.revokedAt) {
      items.set(item.id, { ...item, replyTo: null });
    }
  }
  return [...items.values()].sort(compareMessages);
}

export function mergeLatestMessagePage(
  current: MessageTimeline | undefined,
  page: MessageListResponse,
): MessageTimeline {
  const snapshot = { ...page, latestReadMessageId: page.items.at(-1)?.id };
  if (!current || current.groupId !== page.groupId) return snapshot;
  const items = mergeItems(current.items, page.items);
  const oldestLoaded = current.items.find((message) => !isLocal(message));
  const retainsOldestBoundary =
    !current.isPartial && oldestLoaded && items[0]?.id === oldestLoaded.id;
  return {
    ...snapshot,
    items,
    nextCursor: retainsOldestBoundary ? current.nextCursor : page.nextCursor,
  };
}

export function mergeOlderMessagePage(
  current: MessageTimeline | undefined,
  page: MessageListResponse,
): MessageTimeline {
  if (!current || current.groupId !== page.groupId) return page;
  // Existing records can have newer realtime edits than this historical page.
  return { ...current, items: mergeItems(page.items, current.items), nextCursor: page.nextCursor };
}

export function receiveCreatedMessage(
  current: MessageTimeline | undefined,
  groupId: string,
  message: MessageResponse,
): MessageTimeline | undefined {
  // An event is not an initial page: it carries neither history nor a cursor.
  if (!current || current.groupId !== groupId || message.groupId !== groupId) return current;
  // Timelines are ordered. Replays, local sends and legacy events need full reconciliation.
  const tail = current.items.at(-1);
  if (
    tail?.eventSequence &&
    message.eventSequence &&
    !isLocal(tail) &&
    !isLocal(message) &&
    compareSequences(tail.eventSequence, message.eventSequence) < 0 &&
    !current.items.some(
      (item) => item.id === message.id || (item.revokedAt && item.id === message.replyTo?.id),
    )
  ) {
    return { ...current, items: current.items.concat(message) };
  }
  return { ...current, items: mergeItems(current.items, [message], { preserveReceipt: true }) };
}

export function patchTimelineMessage(
  current: MessageTimeline | undefined,
  groupId: string,
  message: MessageResponse,
): MessageTimeline | undefined {
  if (!current || current.groupId !== groupId || message.groupId !== groupId) return current;
  const index = current.items.findIndex((item) => item.id === message.id);
  const existing = current.items[index];
  if (message.revokedAt) {
    // The original may be outside the loaded window while a reply is still visible.
    let items: MessageResponse[] | undefined;
    for (let i = 0; i < current.items.length; i++) {
      const item = current.items[i]!;
      if (item.replyTo?.id !== message.id) continue;
      items ??= current.items.slice();
      items[i] = { ...item, replyTo: null };
    }
    if (existing) {
      items ??= current.items.slice();
      items[index] = reconcileMessage(existing, message, {});
    }
    return items ? { ...current, items } : current;
  }
  if (!existing) return current;
  const next = reconcileMessage(existing, message, { preserveReceipt: true });
  if (next === existing) return current;
  // A normal edit retains its position. Legacy records and sequence changes need sorting.
  if (
    !existing.eventSequence ||
    existing.eventSequence !== next.eventSequence ||
    isLocal(existing) !== isLocal(next)
  ) {
    return receiveCreatedMessage(current, groupId, message);
  }
  const items = current.items.slice();
  items[index] = next;
  return { ...current, items };
}

export function confirmTimelineMessage(
  current: MessageTimeline | undefined,
  groupId: string,
  localId: string,
  message: MessageResponse,
): MessageTimeline {
  const optimistic = current?.items.find((item) => item.id === localId);
  const existing = current?.items.find((item) => item.id === message.id);
  const confirmed = existing
    ? reconcileMessage(existing, message, { preserveReceipt: true })
    : message;
  const remaining =
    current?.items.filter((item) => item.id !== localId && item.id !== message.id) ?? [];
  const clientKey = optimistic?.clientKey ?? existing?.clientKey ?? localId;
  return {
    ...(current ?? { groupId, isPartial: true as const }),
    items: mergeItems(remaining, [{ ...confirmed, clientKey }]),
  };
}

/** Read latest, bridge any offline gap, then merge with the cache as it is now. */
export async function refreshMessageTimeline(
  fetchPage: (cursor?: string) => Promise<MessageListResponse>,
  getCurrent: () => MessageTimeline | undefined,
): Promise<MessageTimeline> {
  const previous = getCurrent();
  const boundary = previous?.latestReadMessageId;
  const knownIds = new Set(
    boundary
      ? [boundary]
      : previous?.items.filter((message) => !isLocal(message)).map((message) => message.id),
  );
  let page = await fetchPage();
  const groupId = page.groupId;
  const pages = [page.items];
  const cursors = new Set<string>();
  while (
    knownIds.size &&
    page.nextCursor &&
    !page.items.some((message) => knownIds.has(message.id))
  ) {
    if (cursors.has(page.nextCursor)) throw new Error('消息分页游标重复，请重试。');
    cursors.add(page.nextCursor);
    page = await fetchPage(page.nextCursor);
    if (page.groupId !== groupId) throw new Error('消息分页所属频道不一致，请重试。');
    pages.push(page.items);
  }
  // Accumulate first: rebuilding and sorting the entire gap on each page is quadratic.
  // The latest page wins equal revisions, just as in an ordinary refresh.
  const items = pages.length === 1 ? page.items : mergeItems([], pages.reverse().flat());
  return mergeLatestMessagePage(getCurrent(), { groupId, items, nextCursor: page.nextCursor });
}

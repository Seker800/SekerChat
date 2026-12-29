import type { GroupResponse } from '../../lib/groups-api';

export function inboxConversations(
  channels: GroupResponse[], dms: GroupResponse[], userId: string, hiddenDmIds: string[],
) {
  const hidden = new Set(hiddenDmIds);
  const joined = channels.filter(group =>
    !group.isDM && !group.archivedAt && !group.categoryArchivedAt && !group.server?.archivedAt &&
    (group.isMember ?? group.members.some(member => member.userId === userId)),
  );
  const conversations = [...joined, ...dms.filter(dm => !hidden.has(dm.id))];
  const unread = conversations.reduce((sum, group) =>
    group.notificationsMuted ? sum : sum + group.unreadCount, 0);
  return { conversations, unread };
}

export function conversationTime(group: GroupResponse) {
  return group.latestMessage?.createdAt ?? (group.latestMessage ? group.updatedAt : group.createdAt);
}

export function sortConversations(groups: GroupResponse[], pins: ReadonlySet<string>) {
  return [...groups].sort((a, b) =>
    Number(pins.has(b.id)) - Number(pins.has(a.id)) ||
    Date.parse(conversationTime(b)) - Date.parse(conversationTime(a)) ||
    a.id.localeCompare(b.id),
  );
}

export function repeatedChannelNames(groups: GroupResponse[]) {
  const names = new Set<string>();
  const repeated = new Set<string>();
  for (const group of groups) {
    if (group.isDM) continue;
    if (names.has(group.name)) repeated.add(group.name);
    names.add(group.name);
  }
  return repeated;
}

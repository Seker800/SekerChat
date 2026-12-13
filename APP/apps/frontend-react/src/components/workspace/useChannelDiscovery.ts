import { useQuery, useMutation } from '@tanstack/react-query';
import { adminJoinGroup, listAdminDiscoverableGroups } from '../../lib/groups-api';

export function formerChannels(accessToken: string, serverId: string) {
  return {
    queryKey: ['admin-discovery', 'former', serverId],
    queryFn: () => listAdminDiscoverableGroups(accessToken, { scope: 'former', serverId }),
  };
}

export function useChannelDiscovery({
  accessToken,
  selectedServerId,
  enabled,
  pushNotice,
  refreshMembership,
}: {
  accessToken: string;
  selectedServerId: string;
  enabled: boolean;
  pushNotice: (kind: 'error' | 'success', message: string) => void;
  refreshMembership: () => Promise<unknown>;
}) {
  const discoverableQuery = useQuery({
    ...formerChannels(accessToken, selectedServerId),
    enabled: enabled && Boolean(selectedServerId),
    staleTime: 30_000,
  });
  const joinGroupMutation = useMutation({
    mutationFn: (groupId: string) => adminJoinGroup(accessToken, groupId),
    onSuccess: async () => {
      pushNotice('success', '已加入频道。');
      await Promise.all([discoverableQuery.refetch(), refreshMembership()]);
    },
    onError: (error) => {
      pushNotice('error', error instanceof Error ? error.message : '加入频道失败。');
    },
  });

  return { discoverableQuery, joinGroupMutation };
}

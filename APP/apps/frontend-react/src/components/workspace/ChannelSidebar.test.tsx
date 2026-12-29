import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import type { CurrentUserResponse } from '../../lib/auth-api';
import type { GroupResponse } from '../../lib/groups-api';
import { ChannelSidebar } from './ChannelSidebar';
import { inboxConversations } from './inbox';
import { DM_ALBUM_PAGE_ID } from '../../store/dm-special-pages';

vi.mock('../../lib/auth-api', () => ({
  updateUserProfile: vi.fn(),
}));

vi.mock('../../lib/attendance-api', async () => {
  const actual = await vi.importActual<typeof import('../../lib/attendance-api')>('../../lib/attendance-api');
  return {
    ...actual,
    fetchOwnCheckInToday: vi.fn(),
    checkIn: vi.fn(),
    checkOut: vi.fn(),
  };
});

const baseCurrentUser: CurrentUserResponse = {
  id: 'user-1',
  email: 'owner@example.com',
  displayName: 'Owner',
  avatarUrl: null,
  role: 'ADMIN',
  dndUntil: null,
  createdAt: '2026-05-01T00:00:00.000Z',
};

const baseDmGroup: GroupResponse = {
  id: 'dm-1',
  name: 'Member',
  category: '私聊',
  serverId: null,
  server: null,
  isDM: true,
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
  members: [
    {
      userId: 'user-1',
      email: 'owner@example.com',
      displayName: 'Owner',
      avatarUrl: null,
      role: 'ADMIN',
      joinedAt: '2026-05-01T00:00:00.000Z',
      isOnline: true,
      isDnd: false,
    },
    {
      userId: 'user-2',
      email: 'member@example.com',
      displayName: 'Member',
      avatarUrl: null,
      role: 'MEMBER',
      joinedAt: '2026-05-01T00:00:00.000Z',
      isOnline: true,
      isDnd: false,
    },
  ],
};

function renderSidebar(
  overrides: Partial<React.ComponentProps<typeof ChannelSidebar>> = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ChannelSidebar
          mode="dm"
          serverName="私聊"
          serverOptions={[]}
          groups={[baseDmGroup]}
          archivedGroups={[]}
          selectedGroupId="dm-1"
          currentUser={baseCurrentUser}
          accessToken="token"
          onSelectGroup={() => undefined}
          onCloseMobileSidebar={() => undefined}
          onOpenChannelSettings={() => undefined}
          onSetWorkStatus={() => undefined}
          onMoveGroupToServer={() => undefined}
          onRequestArchiveGroup={() => undefined}
          onOpenUserSettings={() => undefined}
          currentUserIsDnd={false}
          {...overrides}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('channel work status labels', () => {
  afterEach(cleanup);

  it('keeps work icons independent of archive rules, actual archival and delivery confirmation', () => {
    const states = ['暂停', '完成', '取消', '打包', '资料'];
    const groups = states.map((status) => ({
      ...baseDmGroup, id: status, name: status, isDM: false,
      archivedAt: status === '暂停' ? null : baseDmGroup.updatedAt,
      workState: { id: status, groupId: status, status, reason: '', updatedAt: baseDmGroup.updatedAt },
      artifactConfirmation: { ...baseDmGroup.artifactConfirmation, isConfirmed: status === '打包' },
    }));
    renderSidebar({
      mode: 'server',
      groups: groups.slice(0, 1),
      archivedGroups: groups.slice(1),
      workStatusDefs: states.map((name) => ({
        name, tone: '#444444', textTone: '#ffffff', isArchive: ['暂停', '完成', '取消'].includes(name),
      })),
    });
    expect(screen.getByRole('img', { name: '暂停' })).toHaveAttribute('data-state', '暂停');
    fireEvent.click(screen.getByRole('button', { name: /已归档/ }));
    for (const status of states.slice(1)) {
      const label = '已归档 · ' + status + (status === '打包' ? ' · 已打包' : '');
      expect(screen.getByRole('img', { name: label })).toHaveAttribute('data-state', status);
    }
  });

  it('keeps initialization quiet and preserves active, packaging and custom labels', () => {
    const groups = ['DISCOVERY', 'IN_PROGRESS', '打包', '待复审'].map((status, index) => ({
      ...baseDmGroup,
      id: String(index),
      isDM: false,
      unreadCount: index === 1 ? 12 : 0,
      workState: {
        id: 'work-' + index,
        groupId: String(index),
        status,
        reason: '',
        updatedAt: baseDmGroup.updatedAt,
      },
    }));
    renderSidebar({ mode: 'server', groups });
    const unread = screen.getByText('12').closest('button')!;
    expect(unread.querySelector('time')).toBeNull();
    expect(screen.getByRole('img', { name: '打包' }).closest('button')!.querySelector('time')).toBeVisible();
    expect(screen.queryByText('初始')).not.toBeInTheDocument();
    for (const label of ['进行中', '打包', '待复审']) {
      expect(screen.getByRole('img', { name: label })).toBeVisible();
    }
  });
});

describe('dm special page navigation', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('renders every special page as a navigation row and routes clicks to the page', () => {
    const onSelectSpecialPage = vi.fn();
    renderSidebar({ onSelectSpecialPage });

    for (const label of ['出勤', '月报', '文章', '相册', '网盘']) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole('button', { name: '相册' }));

    expect(onSelectSpecialPage).toHaveBeenCalledWith(DM_ALBUM_PAGE_ID);
  });
});

describe('album update indicator', () => {
  it('shows one numberless red dot only when the album has updates', () => {
    renderSidebar({ albumHasUpdates: true });
    expect(screen.getByLabelText('相册有新内容')).toBeInTheDocument();
    expect(screen.getByLabelText('相册有新内容')).toHaveTextContent('');

    cleanup();
    renderSidebar({ albumHasUpdates: false });
    expect(screen.queryByLabelText('相册有新内容')).not.toBeInTheDocument();
  });
});

function renderSidebarTree(
  props: Partial<React.ComponentProps<typeof ChannelSidebar>> = {},
  queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  }),
) {
  return (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ChannelSidebar
          mode="dm"
          serverName="私聊"
          serverOptions={[]}
          groups={[baseDmGroup]}
          archivedGroups={[]}
          selectedGroupId="dm-1"
          currentUser={baseCurrentUser}
          accessToken="token"
          onSelectGroup={() => undefined}
          onCloseMobileSidebar={() => undefined}
          onOpenChannelSettings={() => undefined}
          onSetWorkStatus={() => undefined}
          onMoveGroupToServer={() => undefined}
          onRequestArchiveGroup={() => undefined}
          onOpenUserSettings={() => undefined}
          currentUserIsDnd={false}
          {...props}
        />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('ChannelSidebar current user dnd state', () => {
  beforeEach(async () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-07-04T09:30:00.000Z').getTime());
    const { fetchOwnCheckInToday } = await import('../../lib/attendance-api');
    vi.mocked(fetchOwnCheckInToday).mockResolvedValue({
      workDate: '2026-07-04',
      status: 'CHECKED_OUT',
      checkInAt: '2026-07-04T00:00:00.000Z',
      checkOutAt: '2026-07-04T08:30:00.000Z',
      checkInMinutes: 510,
      onlineMinutes: 0,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('renders the current user avatar and notification button from the realtime dnd source', () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    const { rerender } = render(renderSidebarTree({
      currentUser: {
        ...baseCurrentUser,
        dndUntil: null,
      },
      currentUserIsDnd: false,
    }, queryClient));

    expect(screen.getByLabelText('关闭通知')).toHaveAttribute('aria-pressed', 'false');
    expect(document.querySelector('[data-status-kind=\"dnd\"]')).toBeNull();

    rerender(renderSidebarTree({
      currentUser: {
        ...baseCurrentUser,
        dndUntil: null,
      },
      currentUserIsDnd: true,
    }, queryClient));

    expect(screen.getByLabelText('开启通知')).toHaveAttribute('aria-pressed', 'true');
    expect(document.querySelector('[data-status-kind=\"dnd\"]')).not.toBeNull();
  });

  it('keeps the optimistic notification state until realtime state catches up', async () => {
    const { updateUserProfile } = await import('../../lib/auth-api');
    vi.mocked(updateUserProfile).mockResolvedValue({
      id: 'user-1',
      email: 'owner@example.com',
      displayName: 'Owner',
      avatarUrl: null,
      avatarStorageKey: null,
      role: 'ADMIN',
      createdAt: '2026-05-01T00:00:00.000Z',
    });

    renderSidebar({
      currentUserIsDnd: false,
    });

    fireEvent.click(screen.getByLabelText('关闭通知'));

    expect(screen.getByLabelText('开启通知')).toHaveAttribute('aria-pressed', 'true');
  });

  it('routes avatar and identity prompts to the correct profile actions', () => {
    const onOpenUserSettings = vi.fn();
    const onChangeUserAvatar = vi.fn();

    renderSidebar({ onOpenUserSettings, onChangeUserAvatar });

    const avatarPrompt = screen.getByLabelText('修改头像');
    const idPrompt = screen.getByLabelText('打开个人设置，修改昵称 / ID');

    expect(avatarPrompt).toHaveAttribute('data-tooltip', '点击修改头像');
    expect(idPrompt).toHaveAttribute('data-tooltip', '点击修改昵称 / ID');
    expect(avatarPrompt.textContent).toContain('点击修改头像');
    expect(idPrompt.textContent).toContain('点击修改昵称 / ID');

    fireEvent.click(avatarPrompt);
    fireEvent.click(idPrompt);

    expect(onChangeUserAvatar).toHaveBeenCalledTimes(1);
    expect(onOpenUserSettings).toHaveBeenCalledWith('editDisplayName');
  });

  it('auto-opens the attendance panel when today is not checked in', async () => {
    const { fetchOwnCheckInToday } = await import('../../lib/attendance-api');
    vi.mocked(fetchOwnCheckInToday).mockResolvedValue({
      workDate: '2026-07-04',
      status: 'NOT_CHECKED_IN',
      checkInAt: null,
      checkOutAt: null,
      checkInMinutes: 0,
      onlineMinutes: 0,
    });

    renderSidebar();

    const popover = await screen.findByTestId('attendance-popover');
    expect(popover).not.toHaveTextContent('提醒');
    expect(popover).toHaveTextContent('签到');
    expect(screen.getByLabelText('提醒动作')).toBeInTheDocument();
  });

  it('does not auto-open the attendance panel when today is already checked out', async () => {
    renderSidebar();

    await waitFor(() => {
      expect(screen.queryByTestId('attendance-popover')).toBeNull();
    });
  });

  it('opens the same attendance popover for a forced checkout reminder request', async () => {
    const { fetchOwnCheckInToday } = await import('../../lib/attendance-api');
    vi.mocked(fetchOwnCheckInToday).mockResolvedValue({
      workDate: '2026-07-04',
      status: 'CHECKED_IN',
      checkInAt: '2026-07-04T01:00:00.000Z',
      checkOutAt: null,
      checkInMinutes: 510,
      onlineMinutes: 480,
    });

    renderSidebar({
      attendanceReminderRequest: {
        kind: 'checkout',
        nonce: 1,
      },
    });

    const popover = await screen.findByTestId('attendance-popover');
    await waitFor(() => {
      expect(popover).not.toHaveTextContent('提醒');
      expect(popover).toHaveTextContent('签退');
    });
    expect(screen.getByLabelText('提醒动作')).toBeInTheDocument();
  });

  it('keeps the attendance panel open when clicking outside of it', async () => {
    const { fetchOwnCheckInToday } = await import('../../lib/attendance-api');
    vi.mocked(fetchOwnCheckInToday).mockResolvedValue({
      workDate: '2026-07-04',
      status: 'NOT_CHECKED_IN',
      checkInAt: null,
      checkOutAt: null,
      checkInMinutes: 0,
      onlineMinutes: 0,
    });

    renderSidebar();

    const popover = await screen.findByTestId('attendance-popover');

    fireEvent.mouseDown(document.body);

    await waitFor(() => {
      expect(popover).toBeInTheDocument();
      expect(popover).toHaveAttribute('data-state', 'open');
    });
  });
});

describe('unified inbox', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  const channel = {
    ...baseDmGroup, isDM: false, isMember: true, name: '设计', id: 'a', category: '半月',
    unreadCount: 4, latestMessage: {
      text: '新消息', senderId: 'user-1', type: 'TEXT' as const, createdAt: '2026-06-01T00:00:00Z',
    },
  };

  it('counts only visible, unmuted conversations and requires membership even for admins', () => {
    const { conversations, unread } = inboxConversations([
      channel,
      { ...channel, id: 'muted', notificationsMuted: true },
      { ...channel, id: 'other', isMember: false },
      { ...channel, id: 'unknown', isMember: undefined, members: [] },
      { ...channel, id: 'archived', archivedAt: channel.createdAt },
      { ...channel, id: 'old-server', categoryArchivedAt: channel.createdAt },
    ], [
      { ...baseDmGroup, unreadCount: 2 },
      { ...baseDmGroup, id: 'hidden', unreadCount: 5 },
    ], baseCurrentUser.id, ['hidden']);
    expect(conversations.map(group => group.id)).toEqual(['a', 'muted', 'dm-1']);
    expect(unread).toBe(6);
  });

  it('suppresses a secondary click but accepts the next primary press immediately', () => {
    const onSelectGroup = vi.fn();
    renderSidebar({ groups: [channel], onSelectGroup });
    const row = screen.getByText('设计');
    fireEvent.mouseDown(row, { button: 0, ctrlKey: true });
    fireEvent.click(row);
    expect(onSelectGroup).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.mouseDown(row, { button: 0 });
    fireEvent.click(row);
    expect(onSelectGroup).toHaveBeenCalledWith('a');
  });

  it('mixes DMs and channels by message time, disambiguates names and pins on demand', () => {
    const older = {
      ...channel, id: 'b', category: '星际', updatedAt: '2026-09-01T00:00:00Z',
      latestMessage: { ...channel.latestMessage, createdAt: '2026-04-01T00:00:00Z' },
    };
    const { container } = renderSidebar({ groups: [older, baseDmGroup, channel] });
    const ids = () => [...container.querySelectorAll('[data-group-id]')].map(row => row.getAttribute('data-group-id'));
    expect(ids()).toEqual(['a', 'dm-1', 'b']);
    expect(screen.getByText('· 半月')).toBeVisible();
    fireEvent.contextMenu(screen.getByText('· 星际'));
    fireEvent.click(screen.getByText('置顶会话'));
    expect(ids()).toEqual(['b', 'a', 'dm-1']);
  });
});

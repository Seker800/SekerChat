import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ServerRail } from './ServerRail';
import type { ServerRailItem } from './useServerTree';

afterEach(() => {
  cleanup();
});

function renderServerRail({
  canCreateServers = true,
  canManageServerSettings = true,
  canHideServer = false,
  archivedServers = [],
  unjoinedServers = [],
  dmUnreadCount = 0,
  isDMMode = false,
  onOpenCategorySettings = vi.fn(),
  onOpenCreateServer = vi.fn(),
  onOpenDM = vi.fn(),
  onHideServer = vi.fn(),
  onSelect = vi.fn(),
}: {
  canCreateServers?: boolean;
  canManageServerSettings?: boolean;
  canHideServer?: boolean;
  archivedServers?: ServerRailItem[];
  unjoinedServers?: ServerRailItem[];
  dmUnreadCount?: number;
  isDMMode?: boolean;
  onOpenCategorySettings?: (server: ServerRailItem) => void;
  onOpenCreateServer?: () => void;
  onOpenDM?: () => void;
  onHideServer?: (server: ServerRailItem) => void;
  onSelect?: (serverId: string) => void;
} = {}) {
  const activeServer: ServerRailItem = {
    id: 'server-1',
    name: '研发',
    avatarUrl: null,
    activeCount: 1,
    unreadCount: 0,
    isArchived: false,
  };

  render(
    <ServerRail
      servers={[activeServer]}
      archivedServers={archivedServers}
      unjoinedServers={unjoinedServers}
      selectedServerId="server-1"
      isDMMode={isDMMode}
      dmUnreadCount={dmUnreadCount}
      canCreateServers={canCreateServers}
      canManageServerSettings={canManageServerSettings}
      canHideServer={canHideServer}
      onOpenDM={onOpenDM}
      onSelect={onSelect}
      onOpenCreateServer={onOpenCreateServer}
      onOpenCategorySettings={onOpenCategorySettings}
      onHideServer={onHideServer}
    />,
  );
}

describe('ServerRail', () => {
  it('does not substitute a channel count for zero unread messages', () => {
    renderServerRail();
    const server = screen.getByTestId('server-rail-category');
    expect(server.querySelector('[data-unread]')).toBeNull();
    expect(server).not.toHaveTextContent('1');
    expect(server).toHaveAttribute('title', '研发 · 0 条未读');
  });

  it('reveals the create-server action from the collapsed section even without archives', () => {
    const onOpenCreateServer = vi.fn();
    renderServerRail({ onOpenCreateServer });

    expect(screen.queryByRole('button', { name: '新建 Server' })).not.toBeInTheDocument();

    const toggle = screen.getByRole('button', { name: '展开 Server 操作' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: '收起 Server 操作' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: '新建 Server' }));

    expect(onOpenCreateServer).toHaveBeenCalledOnce();
  });

  it('disables the create-server action when the user cannot create servers', () => {
    renderServerRail({ canCreateServers: false });

    fireEvent.click(screen.getByRole('button', { name: '展开 Server 操作' }));

    expect(screen.getByRole('button', { name: '新建 Server' })).toBeDisabled();
  });

  it('keeps archived servers available in the expanded section', () => {
    const onSelect = vi.fn();
    renderServerRail({
      archivedServers: [
        {
          id: 'server-archived',
          name: '旧项目',
          avatarUrl: null,
          activeCount: 0,
          unreadCount: 0,
          isArchived: true,
        },
      ],
      onSelect,
    });

    fireEvent.click(screen.getByTestId('server-management-toggle'));
    expect(screen.getByRole('button', { name: '新建 Server' })).toBeVisible();
    fireEvent.click(screen.getByTitle('旧项目 · 已归档'));

    expect(onSelect).toHaveBeenCalledWith('server-archived');
  });

  it('keeps create and settings permissions independent in the server context menu', () => {
    const onOpenCategorySettings = vi.fn();
    renderServerRail({
      canCreateServers: false,
      canManageServerSettings: true,
      onOpenCategorySettings,
    });

    fireEvent.contextMenu(screen.getByTestId('server-rail-category'));

    expect(screen.getByRole('menuitem', { name: '新建 server' })).toBeDisabled();
    fireEvent.click(screen.getByRole('menuitem', { name: '打开 server 设置' }));
    expect(onOpenCategorySettings).toHaveBeenCalledOnce();
  });

  it('keeps the inbox and active Server navigation working', () => {
    const onOpenDM = vi.fn();
    const onSelect = vi.fn();
    renderServerRail({ onOpenDM, onSelect });

    fireEvent.click(screen.getByRole('button', { name: '私聊/收件箱' }));
    const activeServerButton = screen.getByTestId('server-rail-category');
    fireEvent.mouseDown(activeServerButton);
    fireEvent.click(activeServerButton);

    expect(onOpenDM).toHaveBeenCalledOnce();
    expect(onSelect).toHaveBeenCalledWith('server-1');
  });

  it('opens archived Server settings with a secondary click without selecting it', () => {
    const onOpenCategorySettings = vi.fn();
    const onSelect = vi.fn();
    const archivedServer: ServerRailItem = {
      id: 'server-archived',
      name: '旧项目',
      avatarUrl: null,
      activeCount: 0,
      unreadCount: 0,
      isArchived: true,
    };
    renderServerRail({ archivedServers: [archivedServer], onOpenCategorySettings, onSelect });

    fireEvent.click(screen.getByTestId('server-management-toggle'));
    const archivedButton = screen.getByTitle('旧项目 · 已归档');
    fireEvent.mouseDown(archivedButton, { button: 0, ctrlKey: true, clientX: 20, clientY: 30 });
    fireEvent.click(archivedButton);
    fireEvent.click(screen.getByRole('menuitem', { name: '打开 server 设置' }));

    expect(onSelect).not.toHaveBeenCalled();
    expect(onOpenCategorySettings).toHaveBeenCalledWith(archivedServer);
  });

  it('renders the DM unread cap and active inbox', () => {
    renderServerRail({ dmUnreadCount: 101, isDMMode: true });

    expect(screen.getByText('99+')).toBeInTheDocument();
    expect(screen.getByTitle('收件箱')).toHaveAttribute('aria-current', 'page');
  });

  it('disables settings separately when only Server creation is allowed', () => {
    renderServerRail({ canCreateServers: true, canManageServerSettings: false });

    fireEvent.contextMenu(screen.getByTestId('server-rail-category'));

    expect(screen.getByRole('menuitem', { name: '新建 server' })).toBeEnabled();
    expect(screen.getByRole('menuitem', { name: '打开 server 设置' })).toBeDisabled();
  });

  it('renders unjoined servers in the expanded section and selects them', () => {
    const onSelect = vi.fn();
    renderServerRail({
      unjoinedServers: [
        {
          id: 'server-unjoined',
          name: '外部项目',
          avatarUrl: null,
          activeCount: 0,
          unreadCount: 0,
          isArchived: false,
          isMember: false,
        },
      ],
      onSelect,
    });

    fireEvent.click(screen.getByRole('button', { name: '展开 Server 操作' }));
    expect(screen.getByText('未加入')).toBeInTheDocument();
    fireEvent.click(screen.getByTitle('外部项目 · 未加入'));

    expect(onSelect).toHaveBeenCalledWith('server-unjoined');
  });

  it('disables server settings for unjoined servers', () => {
    renderServerRail({
      unjoinedServers: [
        {
          id: 'server-unjoined',
          name: '外部项目',
          avatarUrl: null,
          activeCount: 0,
          unreadCount: 0,
          isArchived: false,
          isMember: false,
        },
      ],
    });

    fireEvent.click(screen.getByRole('button', { name: '展开 Server 操作' }));
    fireEvent.contextMenu(screen.getByTitle('外部项目 · 未加入'));

    expect(screen.getByRole('menuitem', { name: '打开 server 设置' })).toBeDisabled();
  });

  it('offers the hide action to SUPER_ADMIN for joined, unjoined and archived servers', () => {
    const onHideServer = vi.fn();
    renderServerRail({
      canHideServer: true,
      onHideServer,
      archivedServers: [
        {
          id: 'server-archived',
          name: '旧项目',
          avatarUrl: null,
          activeCount: 0,
          unreadCount: 0,
          isArchived: true,
        },
      ],
      unjoinedServers: [
        {
          id: 'server-unjoined',
          name: '外部项目',
          avatarUrl: null,
          activeCount: 0,
          unreadCount: 0,
          isArchived: false,
          isMember: false,
        },
      ],
    });

    fireEvent.contextMenu(screen.getByTestId('server-rail-category'));
    fireEvent.click(screen.getByRole('menuitem', { name: '隐藏 Server' }));
    expect(onHideServer).toHaveBeenCalledWith(expect.objectContaining({ id: 'server-1' }));

    fireEvent.click(screen.getByRole('button', { name: '展开 Server 操作' }));
    fireEvent.contextMenu(screen.getByTitle('外部项目 · 未加入'));
    fireEvent.click(screen.getByRole('menuitem', { name: '隐藏 Server' }));
    expect(onHideServer).toHaveBeenCalledWith(expect.objectContaining({ id: 'server-unjoined' }));

    fireEvent.contextMenu(screen.getByTitle('旧项目 · 已归档'));
    fireEvent.click(screen.getByRole('menuitem', { name: '隐藏 Server' }));
    expect(onHideServer).toHaveBeenCalledWith(expect.objectContaining({ id: 'server-archived' }));
  });

  it('does not offer the hide action without SUPER_ADMIN', () => {
    renderServerRail({ canHideServer: false });

    fireEvent.contextMenu(screen.getByTestId('server-rail-category'));

    expect(screen.queryByRole('menuitem', { name: '隐藏 Server' })).not.toBeInTheDocument();
  });

  it('does not offer hide for the default Server or legacy pseudo-servers', () => {
    renderServerRail({
      canHideServer: true,
      unjoinedServers: [
        {
          id: 'server-default',
          name: '未分类',
          avatarUrl: null,
          activeCount: 0,
          unreadCount: 0,
          isArchived: false,
          isMember: false,
        },
        {
          id: 'legacy:旧分类',
          name: '旧分类',
          avatarUrl: null,
          activeCount: 0,
          unreadCount: 0,
          isArchived: false,
          isMember: false,
        },
      ],
    });

    fireEvent.click(screen.getByRole('button', { name: '展开 Server 操作' }));

    fireEvent.contextMenu(screen.getByTitle('未分类 · 未加入'));
    expect(screen.queryByRole('menuitem', { name: '隐藏 Server' })).not.toBeInTheDocument();

    fireEvent.contextMenu(screen.getByTitle('旧分类 · 未加入'));
    expect(screen.queryByRole('menuitem', { name: '隐藏 Server' })).not.toBeInTheDocument();
  });
});

import { useCallback, useEffect } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import type { WorkspaceMode } from '../../store/workspace-store';

interface UseWorkspaceNavigationOptions {
  isNarrowViewport: boolean;
  mode: WorkspaceMode;
  navigate: NavigateFunction;
  setIsMobileSidebarOpen: (isOpen: boolean) => void;
  setReplyToMessageId: (messageId: string) => void;
  setWorkspaceMode: (mode: WorkspaceMode) => void;
}

export function useWorkspaceNavigation({
  isNarrowViewport,
  mode,
  navigate,
  setIsMobileSidebarOpen,
  setReplyToMessageId,
  setWorkspaceMode,
}: UseWorkspaceNavigationOptions) {
  useEffect(() => {
    setWorkspaceMode(mode);
  }, [mode, setWorkspaceMode]);

  useEffect(() => {
    if (!isNarrowViewport) {
      setIsMobileSidebarOpen(false);
    }
  }, [isNarrowViewport, setIsMobileSidebarOpen]);

  const navigateToGroup = useCallback((groupId: string, options: { keepMobileSidebarOpen?: boolean } = {}) => {
    if (!options.keepMobileSidebarOpen) {
      setIsMobileSidebarOpen(false);
    }

    setReplyToMessageId('');
    navigate(mode === 'dm' ? `/dm/${groupId}` : `/groups/${groupId}`);
  }, [mode, navigate, setIsMobileSidebarOpen, setReplyToMessageId]);

  return {
    closeMobileSidebar: () => setIsMobileSidebarOpen(false),
    navigateToGroup,
    openMobileSidebar: () => setIsMobileSidebarOpen(true),
  };
}

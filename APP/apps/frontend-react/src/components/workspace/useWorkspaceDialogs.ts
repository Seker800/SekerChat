import { actionFeedback } from '../../utils/actionFeedback';
import { useCallback, useEffect, useState } from 'react';
import type { CurrentUserResponse } from '../../lib/auth-api';

type Notice = { tone: 'success' | 'info' | 'error'; text: string };
type UserSettingsInitialMode = 'summary' | 'editDisplayName';

interface ConfirmDialogState {
  title: string;
  description: string;
  confirmLabel: string;
  isDanger?: boolean;
  onConfirm: () => void;
}

interface UseWorkspaceDialogsOptions {
  currentUser: CurrentUserResponse;
}

export function useWorkspaceDialogs({ currentUser }: UseWorkspaceDialogsOptions) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [isChannelDialogOpen, setIsChannelDialogOpen] = useState(false);
  const [serverDialogState, setServerDialogState] = useState<{
    mode: 'create' | 'settings';
    serverId: string;
    categoryName: string;
  } | null>(null);
  const [createServerName, setCreateServerName] = useState('');
  const [createChannelName, setCreateChannelName] = useState('');
  const [renameServerName, setRenameServerName] = useState('');
  const [memberDialogUserId, setMemberDialogUserId] = useState('');
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [isUserSettingsOpen, setIsUserSettingsOpen] = useState(false);
  const [userSettingsInitialMode, setUserSettingsInitialMode] =
    useState<UserSettingsInitialMode>('summary');
  const [isStartDMDialogOpen, setIsStartDMDialogOpen] = useState(false);
  const [isCreateChannelDialogOpen, setIsCreateChannelDialogOpen] = useState(false);
  const [createChannelInServerName, setCreateChannelInServerName] = useState('');

  useEffect(() => {
    if (!notice) {
      return;
    }

    const timer = window.setTimeout(() => {
      setNotice(null);
    }, 2600);

    return () => window.clearTimeout(timer);
  }, [notice]);

  const pushNotice = useCallback((tone: Notice['tone'], text: string) => {
    if (tone === 'error') actionFeedback('error');
    setNotice({ tone, text });
  }, []);

  const showCopiedNotice = useCallback((text: string) => pushNotice('success', text), [pushNotice]);
  const showErrorNotice = useCallback((text: string) => pushNotice('error', text), [pushNotice]);
  const showInfoNotice = useCallback((text: string) => pushNotice('info', text), [pushNotice]);

  return {
    channelDialog: {
      isOpen: isChannelDialogOpen,
      onClose: () => setIsChannelDialogOpen(false),
    },
    confirmDialog,
    confirmDialogModel: {
      isOpen: Boolean(confirmDialog),
      title: confirmDialog?.title ?? '',
      description: confirmDialog?.description ?? '',
      confirmLabel: confirmDialog?.confirmLabel ?? '',
      isDanger: confirmDialog?.isDanger,
      onClose: () => setConfirmDialog(null),
      onConfirm: () => confirmDialog?.onConfirm(),
    },
    createChannelInServerName,
    createChannelName,
    createServerName,
    isCreateChannelDialogOpen,
    isStartDMDialogOpen,
    closeMemberDialog: () => setMemberDialogUserId(''),
    currentUserId: currentUser.id,
    memberDialogUserId,
    notice,
    openMemberDialog: (memberUserId: string) => setMemberDialogUserId(memberUserId),
    openServerCreateDialog: () => {
      setCreateServerName('');
      setCreateChannelName('');
      setServerDialogState({ mode: 'create', serverId: '', categoryName: '' });
    },
    openServerSettingsDialog: (server: { id: string; name: string }) => {
      setRenameServerName(server.name);
      setServerDialogState({ mode: 'settings', serverId: server.id, categoryName: server.name });
    },
    openUserSettings: (initialMode: UserSettingsInitialMode = 'summary') => {
      setUserSettingsInitialMode(initialMode);
      setIsUserSettingsOpen(true);
    },
    renameServerName,
    serverDialogState,
    setConfirmDialog,
    setCreateChannelInServerName,
    setCreateChannelName,
    setCreateServerName,
    setIsChannelDialogOpen,
    setIsCreateChannelDialogOpen,
    setIsStartDMDialogOpen,
    setRenameServerName,
    setServerDialogState,
    showCopiedNotice,
    showErrorNotice,
    showInfoNotice,
    userSettingsDialog: {
      isOpen: isUserSettingsOpen,
      initialMode: userSettingsInitialMode,
      onClose: () => setIsUserSettingsOpen(false),
    },
    pushNotice,
  };
}

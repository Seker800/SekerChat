import { IconClock, IconX, IconSettings, IconBell, IconBellOff } from '@tabler/icons-react';
import { Link } from 'react-router-dom';
import type { CurrentUserResponse } from '../../lib/auth-api';
import { Avatar } from '../shared/Avatar';
import styles from './ChannelSidebar.module.css';
import { useTranslation } from 'react-i18next';

type AttendanceActionKind = 'checkin' | 'checkout';
type AttendanceActionPhase = 'idle' | 'running' | 'success';

type ChannelSidebarFooterProps = {
  accessToken: string;
  currentUser: CurrentUserResponse;
  isDnd: boolean;
  canAccessAdmin: boolean;
  isAttendancePanelMounted: boolean;
  attendancePanelVisualState: 'open' | 'closed';
  attendanceActionPhase: AttendanceActionPhase;
  attendanceActionProgress: number;
  attendanceActionKind: AttendanceActionKind;
  attendanceActionDisabled: boolean;
  onCloseAttendancePanel: () => void;
  onPerformAttendanceAction: () => void;
  onChangeUserAvatar: () => void;
  onOpenDisplayNameSettings: () => void;
  onToggleDnd: () => void;
};

export function ChannelSidebarFooter({
  accessToken,
  currentUser,
  isDnd,
  canAccessAdmin,
  isAttendancePanelMounted,
  attendancePanelVisualState,
  attendanceActionPhase,
  attendanceActionProgress,
  attendanceActionKind,
  attendanceActionDisabled,
  onCloseAttendancePanel,
  onPerformAttendanceAction,
  onChangeUserAvatar,
  onOpenDisplayNameSettings,
  onToggleDnd,
}: ChannelSidebarFooterProps) {
  const { t } = useTranslation();
  return (
    <div className={styles.userPanel}>
      <div className={styles.userPanelMainRow}>
        <button
          className={styles.userPanelAccount}
          type="button"
          onClick={onChangeUserAvatar}
          data-tooltip={t('account.clickToChangeAvatar')}
          aria-label={t('account.changeAvatar')}
        >
          <Avatar
            avatarUrl={currentUser.avatarUrl}
            name={currentUser.displayName || currentUser.email}
            size={32}
            accessToken={accessToken}
            isOnline
            isDnd={isDnd}
          />
          <span className={styles.tooltipBubble}>{t('account.clickToChangeAvatar')}</span>
        </button>
        <button
          className={styles.userPanelInfo}
          type="button"
          onClick={onOpenDisplayNameSettings}
          data-tooltip={t('account.changeDisplayName')}
          aria-label={t('sidebarFooter.openSettings')}
        >
          <span className={styles.userPanelName}>
            {currentUser.displayName || currentUser.email}
          </span>
          <span className={styles.userPanelEmail}>{currentUser.email}</span>
          <span className={styles.tooltipBubble}>{t('account.changeDisplayName')}</span>
        </button>
        {isAttendancePanelMounted ? (
          <div
            className={styles.attendanceCard}
            data-testid="attendance-popover"
            data-state={attendancePanelVisualState}
          >
            <button
              type="button"
              className={`${styles.attendanceCardAction} ${
                attendanceActionPhase === 'running' ? styles.attendanceCardActionRunning : ''
              } ${attendanceActionPhase === 'success' ? styles.attendanceCardActionSuccess : ''}`}
              aria-label={t('sidebarFooter.attendanceAction')}
              onClick={onPerformAttendanceAction}
              disabled={attendanceActionDisabled || attendanceActionPhase !== 'idle'}
            >
              <span
                className={styles.attendanceCardActionFill}
                style={{
                  width: `${attendanceActionPhase === 'idle' ? 0 : attendanceActionProgress}%`,
                }}
              />
              <span className={styles.attendanceCardActionLabel}>
                <IconClock size={17} aria-hidden />
                {attendanceActionPhase === 'running'
                  ? `${Math.round(attendanceActionProgress)}%`
                  : attendanceActionPhase === 'success'
                    ? attendanceActionKind === 'checkout'
                      ? t('sidebarFooter.checkOutSuccess')
                      : t('sidebarFooter.checkInSuccess')
                    : attendanceActionKind === 'checkout'
                      ? t('sidebarFooter.checkOut')
                      : t('sidebarFooter.checkIn')}
              </span>
            </button>
            <button
              type="button"
              className={styles.attendanceCardClose}
              onClick={onCloseAttendancePanel}
              aria-label={t('sidebarFooter.closeAttendance')}
            >
              <IconX size={14} aria-hidden />
            </button>
          </div>
        ) : null}
        {canAccessAdmin ? (
          <Link to="/admin" className={styles.userPanelGear} title={t('sidebarFooter.admin')} aria-label={t('sidebarFooter.admin')}>
            <IconSettings size={20} stroke={1.8} aria-hidden />
          </Link>
        ) : null}
        <button
          className={`${styles.userPanelGear} ${isDnd ? styles.userPanelGearActive : ''}`}
          aria-pressed={isDnd}
          onClick={onToggleDnd}
          title={isDnd ? t('sidebarFooter.enableNotifications') : t('sidebarFooter.disableNotifications')}
          aria-label={isDnd ? t('sidebarFooter.enableNotifications') : t('sidebarFooter.disableNotifications')}
        >
          {isDnd ? <IconBellOff size={19} /> : <IconBell size={19} />}
        </button>
      </div>
    </div>
  );
}

import { describe, expect, it } from 'vitest';
import {
  DM_ALBUM_PAGE_ID,
  DM_ALBUM_ROUTE,
  DM_ATTENDANCE_PAGE_ID,
  DM_DRIVE_PAGE_ID,
  DM_DRIVE_ROUTE,
  DM_MONTHLY_REPORT_PAGE_ID,
  DM_MONTHLY_REPORT_ROUTE,
  DM_SPECIAL_PAGES,
  DM_SUBSCRIPTION_PAGE_ID,
  DM_SUBSCRIPTION_ROUTE,
  getDmSpecialPage,
  isDmSpecialPageId,
} from './dm-special-pages';

describe('dm special page registry', () => {
  it('registers attendance and monthly report as peer pages', () => {
    expect(isDmSpecialPageId(DM_ATTENDANCE_PAGE_ID)).toBe(true);
    expect(isDmSpecialPageId(DM_MONTHLY_REPORT_PAGE_ID)).toBe(true);
    expect(isDmSpecialPageId(DM_SUBSCRIPTION_PAGE_ID)).toBe(true);
    expect(isDmSpecialPageId(DM_ALBUM_PAGE_ID)).toBe(true);
    expect(isDmSpecialPageId(DM_DRIVE_PAGE_ID)).toBe(true);
    expect(DM_SPECIAL_PAGES.map((page) => page.label)).toEqual([
      '出勤',
      '月报',
      '文章',
      '相册',
      '网盘',
    ]);
    expect(getDmSpecialPage(DM_MONTHLY_REPORT_PAGE_ID)).toMatchObject({
      route: DM_MONTHLY_REPORT_ROUTE,
    });
    expect(getDmSpecialPage(DM_SUBSCRIPTION_PAGE_ID)).toMatchObject({
      label: '文章',
      route: DM_SUBSCRIPTION_ROUTE,
    });
    expect(getDmSpecialPage(DM_ALBUM_PAGE_ID)).toMatchObject({
      label: '相册',
      route: DM_ALBUM_ROUTE,
    });
    expect(getDmSpecialPage(DM_DRIVE_PAGE_ID)).toMatchObject({
      label: '网盘',
      route: DM_DRIVE_ROUTE,
    });
  });

  it('does not classify a real DM id as a special page', () => {
    expect(isDmSpecialPageId('dm-user-123')).toBe(false);
    expect(getDmSpecialPage('dm-user-123')).toBeNull();
  });
});

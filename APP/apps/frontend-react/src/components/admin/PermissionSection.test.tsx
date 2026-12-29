import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { updateSystemConfig } from '../../lib/system-config-api';
import { PermissionSection } from './PermissionSection';

vi.mock('../../lib/system-config-api', () => ({
  fetchSystemConfig: vi.fn().mockResolvedValue({
    rolePermissions: { MEMBER: [], CLI_BOT: [], ADMIN: ['create_group'] },
  }),
  updateSystemConfig: vi.fn().mockResolvedValue({}),
}));

it('keeps role columns independent when saving a permission', async () => {
  render(<PermissionSection accessToken="token" />);
  const matrix = within(await screen.findByRole('table', { name: '权限矩阵' }));
  expect(matrix.getAllByRole('columnheader').map((cell) => cell.textContent))
    .toEqual(['权限', '成员', 'Bot', '管理员']);
  const member = matrix.getByRole('checkbox', { name: '成员 · 创建频道' });
  expect(member).not.toBeChecked();
  fireEvent.click(member);
  expect(matrix.getByRole('checkbox', { name: 'Bot · 创建频道' })).not.toBeChecked();
  expect(matrix.getByRole('checkbox', { name: '管理员 · 创建频道' })).toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  expect(await screen.findByText('已保存')).toBeVisible();
  expect(updateSystemConfig).toHaveBeenCalledWith('token', {
    rolePermissions: { MEMBER: ['create_group'], CLI_BOT: [], ADMIN: ['create_group'] },
  });
});

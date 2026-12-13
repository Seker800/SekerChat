import type { SubscriptionPost } from '../../../lib/subscriptions-api';

export function formatBytes(value: number): string {
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(2)} GB`;
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${value} B`;
}

export function formatStatus(status: SubscriptionPost['status']): string {
  if (status === 'PUBLISHED') return '已发布';
  if (status === 'WITHDRAWN') return '已撤回';
  return '草稿';
}

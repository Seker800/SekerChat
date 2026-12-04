import { apiBaseUrl, authHeaders, fetchApi, parseResponse } from './api-core';

export type DriveEntryKind = 'FILE' | 'FOLDER';

export interface DriveEntry {
  id: string;
  kind: DriveEntryKind;
  name: string;
  mimeType: string | null;
  size: number;
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
  contentUrl: string | null;
}

export interface DriveBreadcrumb {
  id: string;
  name: string;
}

export interface DriveListResult {
  parentId: string | null;
  breadcrumb: DriveBreadcrumb[];
  entries: DriveEntry[];
  truncated: boolean;
  nextCursor: string | null;
}

export interface DriveUsage {
  usedBytes: string;
  quotaBytes: string;
  fileCount: number;
}

export interface DriveDownloadUrl {
  url: string;
  originalName: string;
  mimeType: string;
  size: number;
}

export async function listDriveEntries(
  accessToken: string,
  parentId: string | null,
  cursor: string | null = null,
  signal?: AbortSignal,
): Promise<DriveListResult> {
  const params = new URLSearchParams();
  if (parentId) params.set('parentId', parentId);
  if (cursor) params.set('cursor', cursor);
  const search = params.toString();
  const query = search ? `?${search}` : '';
  const response = await fetchApi(`${apiBaseUrl}/drive/entries${query}`, {
    headers: authHeaders(accessToken),
    signal,
  });
  return parseResponse<DriveListResult>(response);
}

export async function fetchDriveUsage(
  accessToken: string,
  signal?: AbortSignal,
): Promise<DriveUsage> {
  const response = await fetchApi(`${apiBaseUrl}/drive/usage`, {
    headers: authHeaders(accessToken),
    signal,
  });
  return parseResponse<DriveUsage>(response);
}

export async function createDriveFolder(
  accessToken: string,
  name: string,
  parentId: string | null,
): Promise<DriveEntry> {
  const response = await fetchApi(`${apiBaseUrl}/drive/folders`, {
    method: 'POST',
    headers: authHeaders(accessToken),
    body: JSON.stringify({ name, ...(parentId ? { parentId } : {}) }),
  });
  return parseResponse<DriveEntry>(response);
}

export async function updateDriveEntry(
  accessToken: string,
  entryId: string,
  changes: { name?: string; parentId?: string | null },
): Promise<DriveEntry> {
  const response = await fetchApi(`${apiBaseUrl}/drive/entries/${encodeURIComponent(entryId)}`, {
    method: 'PATCH',
    headers: authHeaders(accessToken),
    body: JSON.stringify(changes),
  });
  return parseResponse<DriveEntry>(response);
}

export async function deleteDriveEntry(
  accessToken: string,
  entryId: string,
): Promise<{ deletedCount: number; freedBytes: string }> {
  const response = await fetchApi(`${apiBaseUrl}/drive/entries/${encodeURIComponent(entryId)}`, {
    method: 'DELETE',
    headers: authHeaders(accessToken),
  });
  return parseResponse<{ deletedCount: number; freedBytes: string }>(response);
}

export async function getDriveDownloadUrl(
  accessToken: string,
  entryId: string,
): Promise<DriveDownloadUrl> {
  const response = await fetchApi(
    `${apiBaseUrl}/drive/entries/${encodeURIComponent(entryId)}/download-url`,
    { headers: authHeaders(accessToken) },
  );
  return parseResponse<DriveDownloadUrl>(response);
}

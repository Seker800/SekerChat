import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DrivePage } from './DrivePage';

const listDriveEntries = vi.fn();
const fetchDriveUsage = vi.fn();
const createDriveFolder = vi.fn();
const updateDriveEntry = vi.fn();
const deleteDriveEntry = vi.fn();
const uploadFileViaMultipart = vi.fn();
const downloadFile = vi.fn();

vi.mock('../../../lib/drive-api', () => ({
  listDriveEntries: (...args: unknown[]) => listDriveEntries(...args),
  fetchDriveUsage: (...args: unknown[]) => fetchDriveUsage(...args),
  createDriveFolder: (...args: unknown[]) => createDriveFolder(...args),
  updateDriveEntry: (...args: unknown[]) => updateDriveEntry(...args),
  deleteDriveEntry: (...args: unknown[]) => deleteDriveEntry(...args),
}));

vi.mock('../../../lib/multipart-upload', () => ({
  uploadFileViaMultipart: (...args: unknown[]) => uploadFileViaMultipart(...args),
}));

vi.mock('../../../lib/api-core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/api-core')>()),
  downloadFile: (...args: unknown[]) => downloadFile(...args),
}));

const folder = {
  id: 'folder-1',
  kind: 'FOLDER' as const,
  name: '项目资料',
  mimeType: null,
  size: 0,
  parentId: null,
  createdAt: '2026-12-01T02:00:00.000Z',
  updatedAt: '2026-12-01T02:00:00.000Z',
  contentUrl: null,
};

const file = {
  id: 'file-1',
  kind: 'FILE' as const,
  name: 'report.pdf',
  mimeType: 'application/pdf',
  size: 2048,
  parentId: null,
  createdAt: '2026-12-01T03:00:00.000Z',
  updatedAt: '2026-12-01T03:00:00.000Z',
  contentUrl: 'http://api.local/api/drive/entries/file-1/content',
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <DrivePage accessToken="token" />
    </QueryClientProvider>,
  );
}

describe('DrivePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listDriveEntries.mockResolvedValue({
      parentId: null,
      breadcrumb: [],
      entries: [folder, file],
      truncated: false,
      nextCursor: null,
    });
    fetchDriveUsage.mockResolvedValue({ usedBytes: '2048', quotaBytes: '10485760', fileCount: 1 });
    createDriveFolder.mockResolvedValue({ ...folder, id: 'folder-2', name: '新文件夹' });
    updateDriveEntry.mockResolvedValue({ ...file, name: 'renamed.pdf' });
    deleteDriveEntry.mockResolvedValue({ deletedCount: 1, freedBytes: '2048' });
    uploadFileViaMultipart.mockResolvedValue({ finalized: { kind: 'DRIVE_FILE' } });
    downloadFile.mockResolvedValue(undefined);
  });

  it('lists folders and files with the quota', async () => {
    renderPage();

    expect(await screen.findByTestId('drive-entry-folder-1')).toHaveTextContent('项目资料');
    expect(screen.getByTestId('drive-entry-file-1')).toHaveTextContent('report.pdf');
    expect(screen.getByTestId('drive-quota')).toHaveTextContent('2.0 KB');
    expect(screen.getByTestId('drive-quota')).toHaveTextContent('1 个文件');
  });

  it('opens a folder and asks the API for its children', async () => {
    renderPage();
    await screen.findByTestId('drive-entry-folder-1');
    listDriveEntries.mockResolvedValue({
      parentId: 'folder-1',
      breadcrumb: [{ id: 'folder-1', name: '项目资料' }],
      entries: [],
      truncated: false,
      nextCursor: null,
    });

    fireEvent.click(screen.getByRole('button', { name: '项目资料' }));

    await waitFor(() =>
      expect(listDriveEntries).toHaveBeenLastCalledWith(
        'token',
        'folder-1',
        null,
        expect.anything(),
      ),
    );
    expect(await screen.findByTestId('drive-empty')).toBeInTheDocument();
  });

  it('creates a folder in the current folder', async () => {
    renderPage();
    await screen.findByTestId('drive-entry-folder-1');

    fireEvent.click(screen.getByRole('button', { name: /新建文件夹/ }));
    fireEvent.change(screen.getByPlaceholderText('文件夹名称'), { target: { value: '新文件夹' } });
    fireEvent.click(screen.getByRole('button', { name: '创建' }));

    await waitFor(() => expect(createDriveFolder).toHaveBeenCalledWith('token', '新文件夹', null));
  });

  it('renames an entry inline', async () => {
    renderPage();
    await screen.findByTestId('drive-entry-file-1');

    fireEvent.click(screen.getByRole('button', { name: '重命名 report.pdf' }));
    fireEvent.change(screen.getByDisplayValue('report.pdf'), { target: { value: 'renamed.pdf' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() =>
      expect(updateDriveEntry).toHaveBeenCalledWith('token', 'file-1', { name: 'renamed.pdf' }),
    );
  });

  it('deletes only after confirmation', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderPage();
    await screen.findByTestId('drive-entry-file-1');

    fireEvent.click(screen.getByRole('button', { name: '删除 report.pdf' }));
    expect(deleteDriveEntry).not.toHaveBeenCalled();

    confirmSpy.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: '删除 report.pdf' }));
    await waitFor(() => expect(deleteDriveEntry).toHaveBeenCalledWith('token', 'file-1'));
    confirmSpy.mockRestore();
  });

  it('uploads through the shared multipart client with the drive kind', async () => {
    renderPage();
    await screen.findByTestId('drive-entry-file-1');
    const input = screen.getByTestId('drive-upload-input');
    const picked = new File(['hello'], 'hello.txt', { type: 'text/plain' });

    fireEvent.change(input, { target: { files: [picked] } });

    await waitFor(() =>
      expect(uploadFileViaMultipart).toHaveBeenCalledWith(
        'token',
        'DRIVE_FILE',
        '',
        picked,
        expect.any(Function),
      ),
    );
  });

  it('shows the backend error and a retry action when listing fails', async () => {
    listDriveEntries.mockRejectedValueOnce(new Error('后端不可用'));
    renderPage();

    expect(await screen.findByTestId('drive-error')).toHaveTextContent('后端不可用');
    listDriveEntries.mockResolvedValue({
      parentId: null,
      breadcrumb: [],
      entries: [],
      truncated: false,
      nextCursor: null,
    });
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByTestId('drive-empty')).toBeInTheDocument();
  });

  it('loads the next page when the folder is larger than one page', async () => {
    listDriveEntries.mockReset();
    listDriveEntries
      .mockResolvedValueOnce({
        parentId: null,
        breadcrumb: [],
        entries: [file],
        truncated: true,
        nextCursor: 'file-1',
      })
      .mockResolvedValueOnce({
        parentId: null,
        breadcrumb: [],
        entries: [{ ...file, id: 'file-2', name: 'page-two.pdf' }],
        truncated: false,
        nextCursor: null,
      });
    renderPage();

    await screen.findByTestId('drive-entry-file-1');
    fireEvent.click(screen.getByRole('button', { name: '加载更多' }));

    expect(await screen.findByTestId('drive-entry-file-2')).toHaveTextContent('page-two.pdf');
    expect(listDriveEntries).toHaveBeenLastCalledWith('token', null, 'file-1', expect.anything());
  });

  it('stops the rest of a batch when the quota rejects an upload', async () => {
    uploadFileViaMultipart.mockRejectedValueOnce(
      Object.assign(new Error('网盘空间不足'), { code: 'DRIVE_QUOTA_EXCEEDED' }),
    );
    renderPage();
    await screen.findByTestId('drive-entry-file-1');

    const input = screen.getByTestId('drive-upload-input');
    const first = new File(['a'], 'a.txt', { type: 'text/plain' });
    const second = new File(['b'], 'b.txt', { type: 'text/plain' });
    fireEvent.change(input, { target: { files: [first, second] } });

    await waitFor(() => expect(uploadFileViaMultipart).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('status')).toHaveTextContent('已停止上传');
    expect(await screen.findByRole('alert')).toHaveTextContent('网盘空间不足');
  });

  it('downloads a file through the authenticated content route', async () => {
    renderPage();
    await screen.findByTestId('drive-entry-file-1');

    fireEvent.click(screen.getByRole('button', { name: '下载 report.pdf' }));

    await waitFor(() =>
      expect(downloadFile).toHaveBeenCalledWith(file.contentUrl, 'report.pdf', 'token'),
    );
  });
});

import {
  type EditorState,
  createEditorState,
  isDownloadableAttachment,
} from './article-editor/subscriptionEditorState';
import { SubscriptionEditor } from './article-editor/SubscriptionEditor';
import { formatStatus } from './article-editor/subscriptionFormat';
import { useEffect, useMemo, useState } from 'react';
import { IconPaperclip, IconPinFilled, IconAdjustmentsHorizontal, IconPencilPlus, IconArrowLeft } from '@tabler/icons-react';
import {
  useMutation,
  useQuery,
  useQueryClient,
  useInfiniteQuery,
  type InfiniteData,
} from '@tanstack/react-query';
import { downloadFile } from '../../lib/api-core';
import {
  recordSubscriptionView,
  deleteSubscriptionPost,
  getSubscriptionPost,
  listManageableSubscriptionPosts,
  listSubscriptionPosts,
  setSubscriptionPostPinned,
  subscriptionAttachmentContentUrl,
  withdrawSubscriptionPost,
  type SubscriptionPost,
  type SubscriptionPostSummary,
} from '../../lib/subscriptions-api';
import { SubscriptionMarkdown } from './SubscriptionMarkdown';
import { Avatar } from '../shared/Avatar';
import { userDisplayName } from '../../lib/users-api';
import { FileAttachmentCard } from './FileAttachmentCard';
import styles from './DmSubscriptionPage.module.css';

const DEFAULT_ATTACHMENT_MAX_MB = 5 * 1024;

const publicationDate = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

function formatDate(value: string | null): string {
  if (!value) return '尚未发布';
  return publicationDate.format(new Date(value));
}

interface DmSubscriptionPageProps {
  accessToken: string;
  canManage: boolean;
  attachmentMaxMB?: number;
}

export function DmSubscriptionPage({
  accessToken,
  canManage,
  attachmentMaxMB = DEFAULT_ATTACHMENT_MAX_MB,
}: DmSubscriptionPageProps) {
  const queryClient = useQueryClient();
  const [selectedPostId, setSelectedPostId] = useState('');
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [manageOpen, setShowManage] = useState(false);
  const showManage = canManage && manageOpen;
  useEffect(() => {
    if (!canManage) {
      setShowManage(false);
      setEditor(null);
      queryClient.removeQueries({ queryKey: ['subscriptions', 'manage'] });
    }
  }, [canManage, queryClient]);
  const openEditor = (post?: SubscriptionPost | null) => setEditor(createEditorState(post));

  const postsQuery = useInfiniteQuery({
    queryKey: ['subscriptions'],
    queryFn: ({ pageParam }) => listSubscriptionPosts(accessToken, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    staleTime: 15_000,
  });
  const detailQuery = useQuery({
    queryKey: ['subscriptions', 'detail', selectedPostId],
    queryFn: () => getSubscriptionPost(accessToken, selectedPostId),
    enabled: Boolean(selectedPostId) && !editor,
    staleTime: 5_000,
  });
  const manageQuery = useInfiniteQuery({
    queryKey: ['subscriptions', 'manage'],
    queryFn: ({ pageParam }) => listManageableSubscriptionPosts(accessToken, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: showManage && !editor && !selectedPostId,
    staleTime: 5_000,
  });
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['subscriptions'] }),
      queryClient.invalidateQueries({ queryKey: ['subscription-summary'] }),
    ]);
  };

  const orderedPosts = useMemo(() => {
    const posts = [...(postsQuery.data?.pages.flatMap((page) => page.items) ?? [])];
    return posts.sort((left, right) => {
      const pinnedOrder = Number(right.isPinned) - Number(left.isPinned);
      if (pinnedOrder !== 0) return pinnedOrder;
      const leftTime = new Date(left.publishedAt ?? left.updatedAt).getTime();
      const rightTime = new Date(right.publishedAt ?? right.updatedAt).getTime();
      return rightTime - leftTime;
    });
  }, [postsQuery.data?.pages]);

  const manageItems = manageQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const selectedPost = detailQuery.data ?? null;
  const attachmentMaxBytes = attachmentMaxMB * 1024 * 1024;

  const viewMutation = useMutation({
    mutationFn: (postId: string) => recordSubscriptionView(accessToken, postId),
    onSuccess: (result, postId) => {
      queryClient.setQueryData<SubscriptionPost>(['subscriptions', 'detail', postId], (current) =>
        current ? { ...current, viewCount: result.viewCount, viewers: result.viewers } : current,
      );
      queryClient.setQueryData<InfiniteData<Awaited<ReturnType<typeof listSubscriptionPosts>>>>(
        ['subscriptions'],
        (current) =>
          current
            ? {
                ...current,
                pages: current.pages.map((page) => ({
                  ...page,
                  items: page.items.map((post) =>
                    post.id === postId ? { ...post, viewCount: result.viewCount } : post,
                  ),
                })),
              }
            : current,
      );
    },
  });
  const recordView = viewMutation.mutate;
  useEffect(() => {
    if (selectedPostId && detailQuery.isSuccess) recordView(selectedPostId);
  }, [selectedPostId, detailQuery.isSuccess, recordView]);

  const postActionMutation = useMutation({
    mutationFn: async (action: { kind: 'pin' | 'withdraw' | 'delete'; post: SubscriptionPost }) => {
      if (action.kind === 'pin') {
        return setSubscriptionPostPinned(accessToken, action.post.id, !action.post.isPinned);
      }
      if (action.kind === 'withdraw') {
        return withdrawSubscriptionPost(accessToken, action.post.id);
      }
      return deleteSubscriptionPost(accessToken, action.post.id);
    },
    onSuccess: async (_result, action) => {
      if (action.kind !== 'pin') setSelectedPostId('');
      await refresh();
    },
  });

  const requestDelete = (post: SubscriptionPost) => {
    if (!window.confirm(`确定永久删除“${post.title}”吗？此操作无法撤销。`)) return;
    postActionMutation.mutate({ kind: 'delete', post });
  };

  if (editor && canManage) {
    return (
      <section className={styles.page} data-testid="article-page">
        <SubscriptionEditor
          key={editor.sessionKey}
          initial={editor}
          accessToken={accessToken}
          attachmentMaxBytes={attachmentMaxBytes}
          onClose={() => setEditor(null)}
          onSubmitted={async (publishedId) => {
            setEditor(null);
            await refresh();
            if (publishedId) setSelectedPostId(publishedId);
          }}
        />
      </section>
    );
  }

  if (selectedPostId) {
    return (
      <section className={styles.page} data-testid="article-page">
        <button type="button" className={styles.backButton} onClick={() => setSelectedPostId('')}>
          返回文章列表
        </button>
        {detailQuery.isLoading ? <div className={styles.empty}>正在加载正文…</div> : null}
        {detailQuery.error ? (
          <div className={styles.errorPanel}>
            <span>
              {detailQuery.error instanceof Error ? detailQuery.error.message : '正文加载失败。'}
            </span>
            <button type="button" onClick={() => void detailQuery.refetch()}>
              重试
            </button>
          </div>
        ) : null}
        {selectedPost ? (
          <article className={styles.detail} data-testid="subscription-reading-view">
            <header className={styles.detailHeader}>
              <div className={styles.detailTitle}>
                <h1>{selectedPost.title}</h1>
                {selectedPost.isPinned ? (
                  <IconPinFilled size={13} className={styles.pinnedIcon} aria-label="置顶" />
                ) : null}
              </div>
              <div className={styles.detailMeta}>
                <span>{selectedPost.author.displayName || selectedPost.author.email}</span>
                <time>{formatDate(selectedPost.publishedAt)}</time>
              </div>
            </header>
            <SubscriptionMarkdown
              accessToken={accessToken}
              body={selectedPost.body}
              attachments={selectedPost.attachments}
            />
            {selectedPost.attachments.some(isDownloadableAttachment) ? (
              <section className={styles.attachments}>
                <h2>附件</h2>
                <div className={styles.attachmentList}>
                  {selectedPost.attachments.filter(isDownloadableAttachment).map((attachment) => (
                    <FileAttachmentCard
                      key={attachment.id}
                      filename={attachment.originalName}
                      size={attachment.size}
                      canShare={false}
                      onShare={() => undefined}
                      onDownload={() =>
                        void downloadFile(
                          subscriptionAttachmentContentUrl(attachment.id),
                          attachment.originalName,
                          accessToken,
                        )
                      }
                    />
                  ))}
                </div>
              </section>
            ) : null}
            {canManage ? (
              <footer className={styles.detailAdminActions}>
                <button type="button" onClick={() => openEditor(selectedPost)}>
                  编辑
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void postActionMutation.mutateAsync({ kind: 'pin', post: selectedPost })
                  }
                >
                  {selectedPost.isPinned ? '取消置顶' : '置顶'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void postActionMutation.mutateAsync({ kind: 'withdraw', post: selectedPost })
                  }
                >
                  撤回
                </button>
              </footer>
            ) : null}
            <section className={styles.viewers} aria-label="浏览记录">
              <h2>浏览量 {selectedPost.viewCount ?? 0}</h2>
              {viewMutation.isPending ? <p role="status">正在记录浏览…</p> : null}
              {viewMutation.error && viewMutation.variables === selectedPost.id ? (
                <div className={styles.errorPanel}>
                  <span>
                    {viewMutation.error instanceof Error
                      ? viewMutation.error.message
                      : '浏览记录暂不可用。'}
                  </span>
                  <button type="button" onClick={() => recordView(selectedPost.id)}>
                    重试记录浏览
                  </button>
                </div>
              ) : null}
              <ul className={styles.viewerList}>
                {(selectedPost.viewers ?? []).map((viewer) => (
                  <li key={viewer.userId}>
                    <Avatar
                      avatarUrl={viewer.avatarUrl}
                      name={userDisplayName(viewer)}
                      size={36}
                      accessToken={accessToken}
                    />
                    <span>{userDisplayName(viewer)}</span>
                    <time dateTime={viewer.firstViewedAt} title="首次打开日期">
                      {new Intl.DateTimeFormat('zh-CN', {
                        timeZone: 'Asia/Shanghai',
                        year: 'numeric',
                        month: '2-digit',
                        day: '2-digit',
                      }).format(new Date(viewer.firstViewedAt))}
                    </time>
                  </li>
                ))}
              </ul>
              {!selectedPost.viewers?.length && !viewMutation.isPending ? (
                <p>暂无浏览记录</p>
              ) : null}
            </section>
          </article>
        ) : null}
      </section>
    );
  }

  const [ManageIcon, manageLabel] = showManage ? [IconArrowLeft, '返回'] : [IconAdjustmentsHorizontal, '管理'];
  return (
    <section className={styles.page} data-testid="article-page">
      {canManage ? (
        <div className={styles.adminTextActions}>
          <button className={styles.manageAction} type="button" onClick={() => setShowManage((value) => !value)}>
            <ManageIcon size={16} aria-hidden /> {manageLabel}
          </button>
          <button className={styles.publishAction} type="button" onClick={() => openEditor()}>
            <IconPencilPlus size={17} aria-hidden /> 发布
          </button>
        </div>
      ) : null}

      {postsQuery.isLoading ? <div className={styles.empty}>正在加载文章…</div> : null}
      {postsQuery.error ? (
        <div className={styles.errorPanel}>
          <span>
            {postsQuery.error instanceof Error ? postsQuery.error.message : '文章加载失败。'}
          </span>
          <button type="button" onClick={() => void postsQuery.refetch()}>
            重试
          </button>
        </div>
      ) : null}

      {showManage ? (
        <section className={styles.managePanel}>
          <h2>内容管理</h2>
          {manageQuery.isLoading ? <div className={styles.empty}>正在加载可管理内容…</div> : null}
          {manageQuery.error ? (
            <div className={styles.errorPanel}>
              <span>
                {manageQuery.error instanceof Error
                  ? manageQuery.error.message
                  : '可管理内容加载失败。'}
              </span>
              <button type="button" onClick={() => void manageQuery.refetch()}>
                重试
              </button>
            </div>
          ) : null}
          {!manageQuery.isLoading && !manageQuery.error && manageItems.length === 0 ? (
            <div className={styles.empty}>暂无可管理内容。</div>
          ) : (
            manageItems.map((post) => (
              <div key={post.id} className={styles.manageRow}>
                <div>
                  <strong>{post.title}</strong>
                  <span>
                    {formatStatus(post.status)} · {formatDate(post.updatedAt)}
                  </span>
                </div>
                <div className={styles.manageRowActions}>
                  <button
                    type="button"
                    aria-label={`编辑 ${post.title}`}
                    onClick={() => openEditor(post)}
                  >
                    编辑
                  </button>
                  <button
                    type="button"
                    className={styles.dangerButton}
                    aria-label={`删除 ${post.title}`}
                    onClick={() => requestDelete(post)}
                  >
                    删除
                  </button>
                </div>
              </div>
            ))
          )}
        </section>
      ) : (
        <div className={styles.feed} data-testid="article-feed">
          {orderedPosts.map((post: SubscriptionPostSummary) => (
            <article
              key={post.id}
              data-testid={`subscription-card-${post.id}`}
              className={styles.card}
            >
              <button
                type="button"
                className={styles.cardOpen}
                aria-label={`打开文章 ${post.title}`}
                onClick={() => setSelectedPostId(post.id)}
              >
                <div
                  className={styles.cardTitleRow}
                  data-testid={`subscription-card-title-row-${post.id}`}
                >
                  <div className={styles.cardTitle}>
                    <h2>{post.title}</h2>
                    {post.isPinned ? (
                      <IconPinFilled className={styles.pinnedIcon} size={12} aria-label="置顶" />
                    ) : null}
                  </div>
                  <div className={styles.cardMeta}>
                    <time>{formatDate(post.publishedAt)}</time>
                    <span className={styles.viewCount}>浏览量 {post.viewCount ?? 0}</span>
                  </div>
                </div>
                <p className={styles.summary}>{post.bodyPreview}</p>
                {post.hasAttachments ? (
                  <span className={styles.attachmentMeta}>
                    <IconPaperclip size={13} aria-hidden="true" />
                    {post.attachmentCount} 个附件
                  </span>
                ) : null}
              </button>
            </article>
          ))}
          {!postsQuery.isLoading && !postsQuery.error && orderedPosts.length === 0 ? (
            <div className={styles.empty}>暂无文章。</div>
          ) : null}
        </div>
      )}
      {showManage ? (
        manageQuery.hasNextPage ? (
          <button
            type="button"
            disabled={manageQuery.isFetchingNextPage}
            onClick={() => void manageQuery.fetchNextPage()}
          >
            加载更多管理文章
          </button>
        ) : null
      ) : postsQuery.hasNextPage ? (
        <button
          type="button"
          disabled={postsQuery.isFetchingNextPage}
          onClick={() => void postsQuery.fetchNextPage()}
        >
          加载更多文章
        </button>
      ) : null}
    </section>
  );
}

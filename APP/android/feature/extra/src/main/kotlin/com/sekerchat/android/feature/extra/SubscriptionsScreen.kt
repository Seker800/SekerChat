package com.sekerchat.android.feature.extra

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.PushPin
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.ui.EmptyBox
import com.sekerchat.android.core.ui.ErrorBox
import com.sekerchat.android.core.ui.InlineNotice
import com.sekerchat.android.core.ui.LoadingBox
import com.sekerchat.android.core.ui.formatMessageTime
import kotlinx.coroutines.delay

/**
 * 文章订阅: published articles, newest/pinned first, with the unread counter on top.
 *
 * The counter comes from the server (`GET /api/subscriptions/summary`); this screen never
 * guesses at read state locally.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SubscriptionsScreen(
    container: AppContainer,
    onOpenPost: (String) -> Unit,
    onBack: () -> Unit,
    viewModel: SubscriptionsViewModel = viewModel(factory = subscriptionsViewModelFactory(container)),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()

    // Quiet notes are confirmations, not state: let them fade instead of stacking up.
    LaunchedEffect(state.notice) {
        if (state.notice != null) {
            delay(2500)
            viewModel.clearNotice()
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("文章订阅") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回")
                    }
                },
                actions = {
                    TextButton(
                        onClick = viewModel::markAllRead,
                        enabled = state.items.isNotEmpty() && !state.busy,
                    ) {
                        Text(if (state.busy) "处理中…" else "全部已读")
                    }
                },
            )
        },
    ) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding)) {
            if (state.error != null) InlineNotice(state.error.orEmpty(), isError = true)
            if (state.notice != null) InlineNotice(state.notice.orEmpty())

            PullToRefreshBox(
                isRefreshing = state.refreshing,
                onRefresh = viewModel::refresh,
                modifier = Modifier.fillMaxSize(),
            ) {
                when {
                    state.loading && state.items.isEmpty() -> LoadingBox()

                    state.error != null && state.items.isEmpty() -> ErrorBox(
                        message = state.error.orEmpty(),
                        onRetry = viewModel::refresh,
                    )

                    state.items.isEmpty() -> EmptyBox("还没有发布的文章。")

                    else -> LazyColumn(modifier = Modifier.fillMaxSize()) {
                        item(key = "stats") {
                            // "共" only when the list is complete; a paged list is still growing.
                            val countLabel = if (state.nextCursor == null) {
                                "共 ${state.items.size} 篇"
                            } else {
                                "已加载 ${state.items.size} 篇"
                            }
                            Text(
                                text = "$countLabel · 未读 ${state.unreadCount}",
                                style = MaterialTheme.typography.labelMedium,
                                color = if (state.unreadCount > 0) {
                                    MaterialTheme.colorScheme.primary
                                } else {
                                    MaterialTheme.colorScheme.onSurfaceVariant
                                },
                                modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
                            )
                        }

                        items(state.items, key = { it.id }) { post ->
                            SubscriptionRow(post = post, onClick = { onOpenPost(post.id) })
                            HorizontalDivider(thickness = 0.5.dp)
                        }

                        if (state.nextCursor != null) {
                            item(key = "load-more") {
                                // The footer composes only near the bottom, and a new cursor
                                // re-arms the effect, so paging follows the scroll.
                                LaunchedEffect(state.nextCursor) { viewModel.loadMore() }
                                LoadMoreRow(
                                    loading = state.loadingMore,
                                    onLoadMore = viewModel::loadMore,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SubscriptionRow(post: SubscriptionPostSummary, onClick: () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 12.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (post.isPinned) {
                Icon(
                    Icons.Default.PushPin,
                    contentDescription = "置顶",
                    tint = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(14.dp),
                )
                Spacer(Modifier.width(4.dp))
            }
            Text(
                text = post.title.ifBlank { "（无标题）" },
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Medium,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
        }

        if (post.bodyPreview.isNotBlank()) {
            Spacer(Modifier.height(4.dp))
            Text(
                text = post.bodyPreview,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }

        if (post.tags.isNotEmpty()) {
            Spacer(Modifier.height(4.dp))
            Text(
                text = post.tags.joinToString(" ") { "#$it" },
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.primary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }

        Spacer(Modifier.height(6.dp))
        Text(
            text = summaryMeta(post),
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/** Author · published time · views · attachments, skipping whatever the server left out. */
private fun summaryMeta(post: SubscriptionPostSummary): String {
    val parts = buildList {
        post.author?.label?.let { label -> add(label) }
        formatMessageTime(post.publishedAt).takeIf { it.isNotBlank() }?.let { label -> add(label) }
        add("浏览 ${post.viewCount}")
        if (post.hasAttachments) add("附件 ${post.attachmentCount}")
    }
    return parts.joinToString(" · ")
}

@Composable
private fun LoadMoreRow(loading: Boolean, onLoadMore: () -> Unit) {
    Box(
        modifier = Modifier.fillMaxWidth().padding(16.dp),
        contentAlignment = Alignment.Center,
    ) {
        if (loading) {
            CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
        } else {
            // The effect above normally pages automatically; this stays as the retry path for a
            // footer that is already on screen when a refresh swallows the automatic call.
            TextButton(onClick = onLoadMore) { Text("加载更多") }
        }
    }
}

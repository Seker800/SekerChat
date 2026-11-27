package com.sekerchat.android.feature.extra

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.PlayCircle
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.ui.EmptyBox
import com.sekerchat.android.core.ui.ErrorBox
import com.sekerchat.android.core.ui.InlineNotice
import com.sekerchat.android.core.ui.LoadingBox
import com.sekerchat.android.core.ui.RemoteImage
import kotlinx.coroutines.delay

/**
 * 相册: a 3-column grid of album media with a full-screen viewer.
 *
 * Photos and thumbnails are addressed by the URLs the API returns, so [RemoteImage] reuses the
 * app-wide authenticated fetch + disk cache instead of streaming bytes through Retrofit.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AlbumScreen(
    container: AppContainer,
    onBack: () -> Unit,
    viewModel: AlbumViewModel = viewModel(factory = albumViewModelFactory(container)),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val resolveUrl = remember(container) { { raw: String? -> container.files.resolveUrl(raw) } }
    var openedPhoto by remember { mutableStateOf<AlbumPhoto?>(null) }

    // Opening a photo is the "seen" gesture the album endpoint understands.
    LaunchedEffect(openedPhoto?.id) {
        if (openedPhoto != null) viewModel.markViewed()
    }
    LaunchedEffect(state.notice) {
        if (state.notice != null) {
            delay(2500)
            viewModel.clearNotice()
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("相册") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回")
                    }
                },
                actions = {
                    if (state.hasUpdates) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.padding(end = 16.dp),
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(8.dp)
                                    .clip(CircleShape)
                                    .background(MaterialTheme.colorScheme.primary),
                            )
                            Spacer(Modifier.width(6.dp))
                            Text(
                                text = "有更新",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.primary,
                            )
                        }
                    }
                },
            )
        },
    ) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding)) {
            if (state.error != null) InlineNotice(state.error.orEmpty(), isError = true)
            if (state.notice != null) InlineNotice(state.notice.orEmpty())

            if (state.tags.isNotEmpty()) {
                TagBar(
                    tags = state.tags,
                    selectedTag = state.selectedTag,
                    onSelect = viewModel::selectTag,
                )
            }

            PullToRefreshBox(
                isRefreshing = state.refreshing,
                onRefresh = viewModel::refresh,
                modifier = Modifier.weight(1f),
            ) {
                when {
                    state.loading && state.photos.isEmpty() -> LoadingBox()

                    state.error != null && state.photos.isEmpty() -> ErrorBox(
                        message = state.error.orEmpty(),
                        onRetry = viewModel::refresh,
                    )

                    state.photos.isEmpty() -> EmptyBox(
                        if (state.selectedTag == null) "相册里还没有照片。" else "这个标签下还没有照片。",
                    )

                    else -> PhotoGrid(
                        state = state,
                        resolveUrl = resolveUrl,
                        onOpen = { openedPhoto = it },
                        onLoadMore = viewModel::loadMore,
                    )
                }
            }
        }
    }

    openedPhoto?.let { photo ->
        AlbumPhotoViewer(
            photo = photo,
            resolveUrl = resolveUrl,
            onDismiss = { openedPhoto = null },
        )
    }
}

@Composable
private fun TagBar(
    tags: List<AlbumTag>,
    selectedTag: String?,
    onSelect: (String?) -> Unit,
) {
    LazyRow(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        contentPadding = PaddingValues(horizontal = 4.dp),
    ) {
        item(key = "all") {
            FilterChip(
                selected = selectedTag == null,
                onClick = { onSelect(null) },
                label = { Text("全部") },
            )
        }
        items(tags, key = { it.id }) { tag ->
            FilterChip(
                selected = selectedTag == tag.normalizedName,
                onClick = { onSelect(tag.normalizedName) },
                label = { Text("${tag.name} ${tag.photoCount}") },
            )
        }
    }
}

@Composable
private fun PhotoGrid(
    state: AlbumUiState,
    resolveUrl: (String?) -> String?,
    onOpen: (AlbumPhoto) -> Unit,
    onLoadMore: () -> Unit,
) {
    LazyVerticalGrid(
        columns = GridCells.Fixed(3),
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(2.dp),
        horizontalArrangement = Arrangement.spacedBy(2.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        items(state.photos, key = { it.id }) { photo ->
            AlbumCell(photo = photo, resolveUrl = resolveUrl, onClick = { onOpen(photo) })
        }

        if (state.nextCursor != null) {
            item(key = "load-more", span = { GridItemSpan(maxLineSpan) }) {
                // Re-armed whenever the cursor changes, so it pages on scroll like a list footer.
                LaunchedEffect(state.nextCursor) { onLoadMore() }
                Box(
                    modifier = Modifier.fillMaxWidth().padding(16.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    if (state.loadingMore) {
                        CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                    } else {
                        // Auto-paging covers the normal case; this is the retry when the effect
                        // fired while a refresh was in flight.
                        TextButton(onClick = onLoadMore) { Text("加载更多") }
                    }
                }
            }
        }
    }
}

@Composable
private fun AlbumCell(
    photo: AlbumPhoto,
    resolveUrl: (String?) -> String?,
    onClick: () -> Unit,
) {
    Box(
        modifier = Modifier
            .aspectRatio(1f)
            .clip(RoundedCornerShape(2.dp))
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        val previewUrl = resolveUrl(photo.thumbnailUrl ?: photo.contentUrl.takeIf { !photo.isVideo })
        if (previewUrl != null) {
            RemoteImage(
                url = previewUrl,
                contentDescription = null,
                modifier = Modifier.fillMaxSize(),
                contentScale = ContentScale.Crop,
                targetPx = 480,
            )
        }
        if (photo.isVideo) {
            Box(modifier = Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.25f)))
            Icon(
                Icons.Default.PlayCircle,
                contentDescription = "视频",
                tint = Color.White,
                modifier = Modifier.size(28.dp),
            )
            photo.durationMs?.let { duration ->
                Text(
                    text = formatDuration(duration),
                    style = MaterialTheme.typography.labelSmall,
                    color = Color.White,
                    modifier = Modifier.align(Alignment.BottomEnd).padding(4.dp),
                )
            }
        }
    }
}

@Composable
private fun AlbumPhotoViewer(
    photo: AlbumPhoto,
    resolveUrl: (String?) -> String?,
    onDismiss: () -> Unit,
) {
    var scale by remember(photo.id) { mutableStateOf(1f) }
    var offset by remember(photo.id) { mutableStateOf(Offset.Zero) }

    com.sekerchat.android.core.ui.SlideDialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Box(modifier = Modifier.fillMaxSize().background(Color.Black)) {
            // A video has no in-app player, so show its cover frame rather than raw bytes.
            val url = resolveUrl(
                if (photo.isVideo) photo.thumbnailUrl ?: photo.contentUrl else photo.contentUrl,
            )
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .pointerInput(photo.id) {
                        detectTransformGestures { _, pan, zoom, _ ->
                            scale = (scale * zoom).coerceIn(1f, 4f)
                            offset = if (scale > 1f) offset + pan else Offset.Zero
                        }
                    },
            ) {
                RemoteImage(
                    url = url,
                    contentDescription = null,
                    modifier = Modifier
                        .fillMaxSize()
                        .graphicsLayer {
                            scaleX = scale
                            scaleY = scale
                            translationX = offset.x
                            translationY = offset.y
                        },
                    contentScale = ContentScale.Fit,
                    failureHint = "图片加载失败",
                    targetPx = 1536,
                )
            }

            IconButton(
                onClick = onDismiss,
                modifier = Modifier.align(Alignment.TopEnd).padding(8.dp),
            ) {
                Icon(Icons.Default.Close, contentDescription = "关闭", tint = Color.White)
            }

            Column(modifier = Modifier.align(Alignment.BottomStart).padding(16.dp)) {
                if (photo.isVideo) {
                    Text(
                        text = "视频暂不支持在应用内播放",
                        style = MaterialTheme.typography.bodySmall,
                        color = Color.White,
                    )
                }
                Text(
                    text = formatDateTime(photo.createdAt),
                    style = MaterialTheme.typography.labelMedium,
                    color = Color.White,
                )
                if (photo.width > 0 && photo.height > 0) {
                    Text(
                        text = "${photo.width} × ${photo.height}",
                        style = MaterialTheme.typography.labelSmall,
                        color = Color.White.copy(alpha = 0.7f),
                    )
                }
            }
        }
    }
}

private fun formatDuration(durationMs: Long): String {
    val totalSeconds = durationMs / 1000
    val minutes = totalSeconds / 60
    val seconds = totalSeconds % 60
    return if (minutes >= 60) {
        val hours = minutes / 60
        "%d:%02d:%02d".format(hours, minutes % 60, seconds)
    } else {
        "%d:%02d".format(minutes, seconds)
    }
}

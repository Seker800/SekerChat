package com.sekerchat.android.feature.extra

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sekerchat.android.core.data.AppContainer
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class AlbumUiState(
    val loading: Boolean = true,
    val refreshing: Boolean = false,
    val loadingMore: Boolean = false,
    val error: String? = null,
    val notice: String? = null,
    val photos: List<AlbumPhoto> = emptyList(),
    val tags: List<AlbumTag> = emptyList(),
    /** `null` means "全部"; otherwise a tag's normalized name. */
    val selectedTag: String? = null,
    val nextCursor: String? = null,
    /** New photos the current user has not acknowledged yet (`GET /api/album/update-status`). */
    val hasUpdates: Boolean = false,
)

/** Grid + full-screen viewer for the shared photo album. */
class AlbumViewModel(private val container: AppContainer) : ViewModel() {

    private val api: AlbumApi by lazy { container.client.service(AlbumApi::class.java) }

    private val _state = MutableStateFlow(AlbumUiState())
    val state: StateFlow<AlbumUiState> = _state.asStateFlow()

    /**
     * Bumped by every first-page load. Responses that arrive for a filter the user already left
     * are dropped instead of replacing the grid with the previous tag's photos.
     */
    private var requestToken = 0

    init {
        loadFirstPage(_state.value.selectedTag)
    }

    fun refresh() {
        if (_state.value.refreshing) return
        loadFirstPage(_state.value.selectedTag)
    }

    fun selectTag(normalizedName: String?) {
        if (_state.value.selectedTag == normalizedName) return
        _state.value = _state.value.copy(
            selectedTag = normalizedName,
            photos = emptyList(),
            nextCursor = null,
            loading = true,
            error = null,
        )
        loadFirstPage(normalizedName)
    }

    fun loadMore() {
        val cursor = _state.value.nextCursor ?: return
        if (_state.value.loadingMore || _state.value.refreshing) return
        val tag = _state.value.selectedTag
        val token = requestToken
        viewModelScope.launch {
            _state.value = _state.value.copy(loadingMore = true)
            runCatching { loadPage(cursor = cursor, tag = tag) }
                .onSuccess { page ->
                    if (token != requestToken) return@onSuccess
                    val existing = _state.value.photos
                    val known = existing.mapTo(mutableSetOf()) { it.id }
                    _state.value = _state.value.copy(
                        loadingMore = false,
                        photos = existing + page.items.filter { known.add(it.id) },
                        nextCursor = page.nextCursor,
                    )
                }
                .onFailure { error ->
                    if (token != requestToken) return@onFailure
                    _state.value = _state.value.copy(
                        loadingMore = false,
                        // Stop the auto-paging footer from retrying the same failing cursor forever.
                        nextCursor = null,
                        error = error.message ?: "加载更多照片失败。",
                    )
                }
        }
    }

    /**
     * Called when a photo is opened full screen. The server tracks "album viewed up to revision",
     * so acknowledging here clears the "有更新" marker for the next visit.
     */
    fun markViewed() {
        viewModelScope.launch {
            runCatching { requestJson { api.markViewed() }.toAlbumUpdateStatus() }
                .onSuccess { status ->
                    _state.value = _state.value.copy(hasUpdates = status.hasUpdates, notice = null)
                }
                .onFailure { error ->
                    _state.value = _state.value.copy(
                        notice = error.message ?: "已看状态同步失败。",
                    )
                }
        }
    }

    fun clearNotice() {
        if (_state.value.notice != null) _state.value = _state.value.copy(notice = null)
    }

    private fun loadFirstPage(tag: String?) {
        val token = ++requestToken
        viewModelScope.launch {
            _state.value = _state.value.copy(refreshing = true, error = null)
            runCatching {
                val page = loadPage(cursor = null, tag = tag)
                // Tags and the update marker are secondary: a failure there must not hide photos.
                val tags = runCatching { loadTags() }.getOrDefault(_state.value.tags)
                val status = runCatching { loadUpdateStatus() }.getOrNull()
                Triple(page, tags, status)
            }.onSuccess { (page, tags, status) ->
                if (token != requestToken) return@onSuccess
                _state.value = _state.value.copy(
                    loading = false,
                    refreshing = false,
                    loadingMore = false,
                    photos = page.items,
                    nextCursor = page.nextCursor,
                    tags = tags,
                    hasUpdates = status?.hasUpdates ?: _state.value.hasUpdates,
                    error = null,
                )
            }.onFailure { error ->
                if (token != requestToken) return@onFailure
                _state.value = _state.value.copy(
                    loading = false,
                    refreshing = false,
                    loadingMore = false,
                    error = error.message ?: "相册加载失败，请下拉重试。",
                )
            }
        }
    }

    private suspend fun loadPage(cursor: String?, tag: String?): AlbumPage =
        requestJson { api.photos(cursor = cursor, tag = tag, limit = PAGE_SIZE) }.toAlbumPage()

    private suspend fun loadTags(): List<AlbumTag> =
        requestJsonArray { api.tags() }.objectList().map { it.toAlbumTag() }

    private suspend fun loadUpdateStatus(): AlbumUpdateStatus =
        requestJson { api.updateStatus() }.toAlbumUpdateStatus()

    private companion object {
        /** 3-column grid: 30 photos is ten rows, a comfortable first page. */
        const val PAGE_SIZE = 30
    }
}

fun albumViewModelFactory(container: AppContainer): androidx.lifecycle.ViewModelProvider.Factory =
    object : androidx.lifecycle.ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T =
            AlbumViewModel(container) as T
    }

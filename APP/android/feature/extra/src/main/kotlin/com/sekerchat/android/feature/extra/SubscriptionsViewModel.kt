package com.sekerchat.android.feature.extra

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sekerchat.android.core.data.AppContainer
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class SubscriptionsUiState(
    val loading: Boolean = true,
    val refreshing: Boolean = false,
    val loadingMore: Boolean = false,
    /** True while "全部已读" is in flight. */
    val busy: Boolean = false,
    val error: String? = null,
    /** Transient confirmation shown as a quiet inline note. */
    val notice: String? = null,
    val items: List<SubscriptionPostSummary> = emptyList(),
    val nextCursor: String? = null,
    val unreadCount: Int = 0,
)

/**
 * Reader-side article list.
 *
 * The list and the summary are fetched together: the contract splits the unread counter
 * (`SubscriptionSummaryResponseDto`) from the page (`SubscriptionListResponseDto`), and the page
 * only carries a deprecated copy of it.
 */
class SubscriptionsViewModel(private val container: AppContainer) : ViewModel() {

    private val api: SubscriptionsApi by lazy { container.client.service(SubscriptionsApi::class.java) }

    private val _state = MutableStateFlow(SubscriptionsUiState())
    val state: StateFlow<SubscriptionsUiState> = _state.asStateFlow()

    /** Bumped by every refresh so a page that arrives from an older cursor is discarded. */
    private var generation = 0

    init {
        refresh()
    }

    fun refresh() {
        if (_state.value.refreshing) return
        val token = ++generation
        viewModelScope.launch {
            // `notice` is left alone on purpose: a refresh triggered by "全部已读" must not
            // swallow the confirmation it was triggered from.
            _state.value = _state.value.copy(refreshing = true, error = null)
            runCatching {
                val page = requestJson { api.posts(cursor = null) }.toSubscriptionListPage()
                // A failing summary must not blank the list; the page already carries a copy.
                val summary = runCatching { requestJson { api.summary() }.toSubscriptionReadSummary() }.getOrNull()
                page to summary
            }.onSuccess { (page, summary) ->
                if (token != generation) return@onSuccess
                _state.value = _state.value.copy(
                    loading = false,
                    refreshing = false,
                    loadingMore = false,
                    items = page.items,
                    nextCursor = page.nextCursor,
                    unreadCount = summary?.unreadCount ?: page.unreadCount,
                    error = null,
                )
            }.onFailure { error ->
                if (token != generation) return@onFailure
                _state.value = _state.value.copy(
                    loading = false,
                    refreshing = false,
                    loadingMore = false,
                    error = error.message ?: "文章列表加载失败，请下拉重试。",
                )
            }
        }
    }

    fun loadMore() {
        val cursor = _state.value.nextCursor ?: return
        if (_state.value.loadingMore || _state.value.refreshing) return
        val token = generation
        viewModelScope.launch {
            _state.value = _state.value.copy(loadingMore = true)
            runCatching { requestJson { api.posts(cursor = cursor) }.toSubscriptionListPage() }
                .onSuccess { page ->
                    if (token != generation) return@onSuccess
                    val existing = _state.value.items
                    val known = existing.mapTo(mutableSetOf()) { it.id }
                    _state.value = _state.value.copy(
                        loadingMore = false,
                        items = existing + page.items.filter { known.add(it.id) },
                        nextCursor = page.nextCursor,
                    )
                }
                .onFailure { error ->
                    if (token != generation) return@onFailure
                    // Keep what is on screen but stop auto-paging the failing cursor; the error
                    // note plus pull-to-refresh is the retry path.
                    _state.value = _state.value.copy(
                        loadingMore = false,
                        nextCursor = null,
                        error = error.message ?: "加载更多失败。",
                    )
                }
        }
    }

    fun markAllRead() {
        if (_state.value.busy) return
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, error = null, notice = null)
            runCatching { requestJson { api.markAllRead() }.toSubscriptionReadSummary() }
                .onSuccess { summary ->
                    _state.value = _state.value.copy(
                        busy = false,
                        unreadCount = summary.unreadCount,
                        notice = "已全部标记为已读。",
                    )
                    refresh()
                }
                .onFailure { error ->
                    _state.value = _state.value.copy(
                        busy = false,
                        error = error.message ?: "标记失败，请重试。",
                    )
                }
        }
    }

    fun clearNotice() {
        if (_state.value.notice != null) _state.value = _state.value.copy(notice = null)
    }
}

fun subscriptionsViewModelFactory(container: AppContainer): androidx.lifecycle.ViewModelProvider.Factory =
    object : androidx.lifecycle.ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T =
            SubscriptionsViewModel(container) as T
    }

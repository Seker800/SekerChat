package com.sekerchat.android.feature.extra

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sekerchat.android.core.data.AppContainer
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class SubscriptionPostUiState(
    val loading: Boolean = true,
    /** True while the read acknowledgement is in flight. */
    val marking: Boolean = false,
    val markedRead: Boolean = false,
    val error: String? = null,
    val notice: String? = null,
    val post: SubscriptionPostDetail? = null,
)

/**
 * One article, read-only.
 *
 * Opening the article acknowledges it: the backend turns a read into a view record
 * (`POST /subscriptions/{postId}/read` -> `recordView`), which is also what feeds the
 * "浏览 N 次" counter and the viewer list shown at the bottom of the screen.
 */
class SubscriptionPostViewModel(
    private val container: AppContainer,
    private val postId: String,
) : ViewModel() {

    private val api: SubscriptionsApi by lazy { container.client.service(SubscriptionsApi::class.java) }

    private val _state = MutableStateFlow(SubscriptionPostUiState())
    val state: StateFlow<SubscriptionPostUiState> = _state.asStateFlow()

    init {
        load()
    }

    fun load() {
        viewModelScope.launch {
            _state.value = _state.value.copy(loading = true, error = null)
            runCatching { requestJson { api.post(postId) }.toSubscriptionDetail() }
                .onSuccess { post ->
                    _state.value = _state.value.copy(loading = false, post = post, error = null)
                    if (!_state.value.markedRead) markRead()
                }
                .onFailure { error ->
                    _state.value = _state.value.copy(
                        loading = false,
                        error = error.message ?: "文章加载失败，请重试。",
                    )
                }
        }
    }

    fun markRead() {
        if (_state.value.marking || _state.value.markedRead) return
        viewModelScope.launch {
            _state.value = _state.value.copy(marking = true, error = null)
            runCatching { requestJson { api.markRead(postId) } }
                .onSuccess {
                    _state.value = _state.value.copy(
                        marking = false,
                        markedRead = true,
                        notice = "已标记为已读。",
                    )
                    // The summary response has no view counter, so pick the fresh article up once.
                    refreshQuietly()
                }
                .onFailure { error ->
                    _state.value = _state.value.copy(
                        marking = false,
                        error = error.message ?: "标记已读失败，请重试。",
                    )
                }
        }
    }

    fun retry() = load()

    fun clearNotice() {
        if (_state.value.notice != null) _state.value = _state.value.copy(notice = null)
    }

    private fun refreshQuietly() {
        viewModelScope.launch {
            runCatching { requestJson { api.post(postId) }.toSubscriptionDetail() }
                .onSuccess { post -> _state.value = _state.value.copy(post = post) }
        }
    }
}

fun subscriptionPostViewModelFactory(
    container: AppContainer,
    postId: String,
): androidx.lifecycle.ViewModelProvider.Factory =
    object : androidx.lifecycle.ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T =
            SubscriptionPostViewModel(container, postId) as T
    }

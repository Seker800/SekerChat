package com.sekerchat.android.feature.messages

import android.net.Uri
import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sekerchat.android.core.data.DraftStore
import com.sekerchat.android.core.data.ActiveGroupTracker
import com.sekerchat.android.core.data.GroupsRepository
import com.sekerchat.android.core.data.MessagesRepository
import com.sekerchat.android.core.data.FilesRepository
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.data.SessionState
import com.sekerchat.android.core.data.TimelineItem
import com.sekerchat.android.core.model.GroupMember
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

data class MessagesUiState(
    val groupName: String = "",
    val items: List<TimelineItem> = emptyList(),
    val loadingInitial: Boolean = true,
    val historyFailed: Boolean = false,
    val loadingOlder: Boolean = false,
    /** True while a sync of the newest page is running (pull/manual/reconnect). */
    val syncing: Boolean = false,
    val canLoadOlder: Boolean = false,
    val canLoadNewer: Boolean = false,
    val movingWindow: Boolean = false,
    val error: String? = null,
    val sending: Boolean = false,
    val uploadLabel: String? = null,
    val currentUserId: String? = null,
    val muted: Boolean = false,
    val members: List<GroupMember> = emptyList(),
    val draft: String = "",
)

/**
 * One conversation.
 *
 * Reads the timeline from Room, refuses to advance the read cursor past what the user can see,
 * and keeps failed sends visible so they can be retried instead of silently disappearing.
 */
class MessagesViewModel(
    currentUserId: String?,
    private val drafts: DraftStore,
    private val activeGroup: ActiveGroupTracker,
    private val groups: GroupsRepository,
    private val messages: MessagesRepository,
    private val files: FilesRepository,
    private val groupId: String,
) : ViewModel() {

    private val _state = MutableStateFlow(MessagesUiState())
    val state: StateFlow<MessagesUiState> = _state.asStateFlow()

    private val history = MessageHistory()
    private var observers: Job? = null
    private var releaseGroup: (() -> Unit)? = null

    init {
        _state.value = MessagesUiState(currentUserId = currentUserId, draft = drafts.get(groupId))
    }

    fun enterScreen() {
        if (observers != null) return
        releaseGroup = activeGroup.enter(groupId)
        observers = viewModelScope.launch { observeConversation() }
        refresh()
    }

    private fun CoroutineScope.observeConversation() {
        launch {
            groups.observeGroup(groupId).collect { group ->
                _state.value = _state.value.copy(
                    groupName = group?.name.orEmpty(),
                    muted = group?.notificationsMuted == true,
                    members = group?.members.orEmpty(),
                )
            }
        }

        launch {
            history.anchor.collectLatest { anchor ->
                messages.observeTimeline(groupId, anchor).collect { window ->
                    history.onWindow(window)
                    _state.value = _state.value.copy(
                        items = window.items,
                        loadingInitial = false,
                        movingWindow = false,
                        canLoadNewer = anchor != null,
                        canLoadOlder = history.hasMore,
                    )
                }
            }
        }

        launch {
            state.map { it.items }
                .distinctUntilChanged()
                .map { items ->
                    items.asSequence().filterIsInstance<TimelineItem.Confirmed>()
                        .mapNotNull { it.message.eventSequence }
                        .maxWithOrNull(compareBy<String> { it.length }.thenBy { it })
                }
                .distinctUntilChanged()
                .collect { sequence ->
                    if (sequence != null) messages.advanceReadCursor(groupId, sequence)
                }
        }
    }

    /**
     * Fetches the newest page over HTTP and marks the conversation read.
     *
     * This is the only real "refresh" a chat has: the WebSocket is a delivery optimisation, so a
     * manual sync (or coming back to the screen) must always be able to rebuild the list.
     */
    fun refresh() {
        if (_state.value.syncing || observers == null) return
        viewModelScope.launch {
            _state.value = _state.value.copy(syncing = true, error = null)
            val result = runCatching { messages.refreshLatest(groupId) }
            result.onSuccess { cursor ->
                history.onRefresh(cursor)
                _state.value = _state.value.copy(canLoadOlder = history.hasMore, historyFailed = false)
                if (observers != null) {
                    runCatching { groups.markRead(groupId) }.onFailure { if (it is CancellationException) throw it }
                }
            }
            _state.value = result.exceptionOrNull()?.let { error ->
                if (error is CancellationException) throw error
                Log.w("MessagesViewModel", "Refresh failed: ${error.javaClass.simpleName}")
                _state.value.copy(
                    syncing = false,
                    loadingInitial = false,
                    error = error.message ?: "同步消息失败，请重试。",
                )
            } ?: _state.value.copy(syncing = false)
        }
    }

    fun loadNewer() {
        if (!_state.value.canLoadNewer || _state.value.movingWindow || _state.value.loadingOlder) return
        viewModelScope.launch {
            _state.value = _state.value.copy(movingWindow = true)
            try {
                history.loadNewer { messages.newerAnchor(groupId, it) }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                history.latest()
                _state.value = _state.value.copy(error = error.message ?: "读取消息失败，请重试。")
            }
        }
    }

    fun loadOlder() {
        if (_state.value.loadingOlder || _state.value.movingWindow || !history.hasMore) return
        viewModelScope.launch {
            _state.value = _state.value.copy(loadingOlder = true, historyFailed = false)
            val before = history.anchor.value
            try {
                history.loadOlder { messages.loadOlder(groupId, it) }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                Log.w("MessagesViewModel", "History fetch failed: ${error.javaClass.simpleName}")
                _state.value = _state.value.copy(historyFailed = true)
            } finally {
                _state.value = _state.value.copy(
                    loadingOlder = false,
                    movingWindow = before != history.anchor.value,
                    canLoadOlder = history.hasMore,
                )
            }
        }
    }

    fun updateDraft(text: String) {
        drafts.set(groupId, text)
        _state.value = _state.value.copy(draft = text)
    }

    fun sendText(text: String, replyToMessageId: String? = null) {
        val body = text.trim()
        if (body.isEmpty()) return
        history.latest()
        drafts.clear(groupId)
        _state.value = _state.value.copy(draft = "")
        // No "one at a time" guard: each send gets its own pending row, so quick successive
        // messages must not be dropped.
        viewModelScope.launch {
            _state.value = _state.value.copy(sending = true)
            messages.sendText(groupId, body, replyToMessageId)
            _state.value = _state.value.copy(sending = false)
        }
    }

    fun retry(clientMessageId: String) {
        viewModelScope.launch { messages.retry(clientMessageId) }
    }

    fun edit(messageId: String, text: String) {
        if (text.isBlank()) return
        viewModelScope.launch {
            runCatching { messages.editMessage(groupId, messageId, text) }
                .onFailure { error ->
                    if (error is CancellationException) throw error
                    _state.value = _state.value.copy(error = error.message ?: "这条消息不能编辑。")
                }
        }
    }

    fun revoke(messageId: String) {
        viewModelScope.launch {
            runCatching { messages.revokeMessage(groupId, messageId) }
                .onFailure { error ->
                    if (error is CancellationException) throw error
                    _state.value = _state.value.copy(error = error.message ?: "撤回失败。")
                }
        }
    }

    /** Picks, uploads and sends one attachment, reporting progress in the composer area. */
    fun sendAttachment(uri: Uri) {
        viewModelScope.launch {
            val file = files.describe(uri) ?: run {
                _state.value = _state.value.copy(error = "读不到这个文件，请换一个。")
                return@launch
            }
            history.latest()
            _state.value = _state.value.copy(uploadLabel = "上传中 0%")
            val result = files.upload(groupId, file) { sent, total ->
                val percent = if (total <= 0) 0 else ((sent * 100) / total).toInt()
                _state.value = _state.value.copy(uploadLabel = "上传中 $percent%")
            }
            _state.value = _state.value.copy(uploadLabel = null)
            result
                .onSuccess { attachment ->
                    messages.sendAttachment(
                        groupId = groupId,
                        fileId = attachment.id,
                        fileName = attachment.originalName,
                        kind = attachment.resolvedKind,
                    ).onFailure { error ->
                        if (error is CancellationException) throw error
                        _state.value = _state.value.copy(error = error.message ?: "发送文件失败。")
                    }
                }
                .onFailure { error ->
                    if (error is CancellationException) throw error
                    _state.value = _state.value.copy(error = error.message ?: "上传失败。")
                }
        }
    }

    fun clearError() {
        _state.value = _state.value.copy(error = null)
    }

    fun leaveScreen() {
        observers?.cancel()
        observers = null
        releaseGroup?.invoke()
        releaseGroup = null
    }

    override fun onCleared() {
        leaveScreen()
        super.onCleared()
    }
}

fun messagesViewModelFactory(
    container: AppContainer,
    groupId: String,
): androidx.lifecycle.ViewModelProvider.Factory = object : androidx.lifecycle.ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T =
        MessagesViewModel(
            currentUserId = (container.session.state.value as? SessionState.LoggedIn)?.user?.id,
            drafts = container.drafts,
            activeGroup = container.activeGroup,
            groups = container.groups,
            messages = container.messages,
            files = container.files,
            groupId = groupId,
        ) as T
}

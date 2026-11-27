package com.sekerchat.android.feature.channels

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.data.SessionState
import com.sekerchat.android.core.model.Group
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class GroupSettingsUiState(
    val group: Group? = null,
    val emailDraft: String = "",
    val busy: Boolean = false,
    val error: String? = null,
    val notice: String? = null,
    val leftGroup: Boolean = false,
)

class GroupSettingsViewModel(
    private val container: AppContainer,
    private val groupId: String,
) : ViewModel() {

    private val _state = MutableStateFlow(GroupSettingsUiState())
    val state: StateFlow<GroupSettingsUiState> = _state.asStateFlow()

    val currentUserId: String?
        get() = (container.session.state.value as? SessionState.LoggedIn)?.user?.id

    init {
        viewModelScope.launch {
            container.groups.observeGroup(groupId).collect { group ->
                _state.value = _state.value.copy(group = group)
            }
        }
        refresh()
    }

    fun refresh() {
        viewModelScope.launch {
            runCatching { container.groups.refreshGroup(groupId) }
                .onFailure { _state.value = _state.value.copy(error = it.message) }
        }
    }

    fun updateEmailDraft(value: String) {
        _state.value = _state.value.copy(emailDraft = value, error = null)
    }

    fun rename(name: String) {
        if (name.isBlank()) return
        run("改名成功") { container.groups.renameGroup(groupId, name.trim()) }
    }

    fun setMuted(muted: Boolean) {
        run(if (muted) "已静音" else "已取消静音") { container.groups.setMuted(groupId, muted) }
    }

    fun setArchived(archived: Boolean) {
        run(if (archived) "已归档" else "已取消归档") { container.groups.setArchived(groupId, archived) }
    }

    fun invite() {
        val email = _state.value.emailDraft.trim()
        if (email.isEmpty()) return
        run("已邀请 $email") {
            container.groups.invite(groupId, email)
            _state.value = _state.value.copy(emailDraft = "")
        }
    }

    fun setRole(userId: String, role: String) {
        run("角色已更新") { container.groups.updateMemberRole(groupId, userId, role) }
    }

    fun removeMember(userId: String) {
        run("已移除成员") { container.groups.removeMember(groupId, userId) }
    }

    fun uploadIcon(uri: android.net.Uri) {
        val bytes = container.files.readBytes(uri)
        if (bytes == null) {
            _state.value = _state.value.copy(error = "图片太大或读取失败，请换一张小于 5MB 的图片。")
            return
        }
        val mime = uri.let { runCatching { container.files.describe(it)?.mimeType }.getOrNull() } ?: "image/png"
        run("图标已更新") { container.groups.uploadServerIcon(groupId, bytes, mime) }
    }

    fun leave() {
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, error = null)
            runCatching { container.groups.leave(groupId) }
                .onSuccess { _state.value = _state.value.copy(busy = false, leftGroup = true) }
                .onFailure { _state.value = _state.value.copy(busy = false, error = it.message) }
        }
    }

    private fun run(notice: String, block: suspend () -> Unit) {
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, error = null, notice = null)
            runCatching { block() }
                .onSuccess { _state.value = _state.value.copy(busy = false, notice = notice) }
                .onFailure { _state.value = _state.value.copy(busy = false, error = it.message) }
        }
    }
}

fun groupSettingsViewModelFactory(
    container: AppContainer,
    groupId: String,
): androidx.lifecycle.ViewModelProvider.Factory = object : androidx.lifecycle.ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T =
        GroupSettingsViewModel(container, groupId) as T
}

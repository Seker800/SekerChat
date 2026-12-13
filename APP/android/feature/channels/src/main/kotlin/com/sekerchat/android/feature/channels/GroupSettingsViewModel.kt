package com.sekerchat.android.feature.channels

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.data.operationResult
import com.sekerchat.android.core.data.GroupsRepository
import com.sekerchat.android.core.data.SessionState
import com.sekerchat.android.core.data.FilesRepository
import com.sekerchat.android.core.model.Group
import com.sekerchat.android.core.model.UserOption
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class GroupSettingsUiState(
    val group: Group? = null,
    /** 可邀请的人：服务端已经排除了自己、机器人、已禁用的账号和本频道现有成员。 */
    val inviteCandidates: List<UserOption> = emptyList(),
    val inviteQuery: String = "",
    val inviteCandidatesLoading: Boolean = false,
    val inviteCandidatesError: String? = null,
    val busy: Boolean = false,
    val error: String? = null,
    val notice: String? = null,
    val leftGroup: Boolean = false,
)

class GroupSettingsViewModel(
    private val repository: GroupsRepository,
    private val files: FilesRepository,
    val currentUserId: String?,
    private val groupId: String,
) : ViewModel() {

    private val _state = MutableStateFlow(GroupSettingsUiState())
    val state: StateFlow<GroupSettingsUiState> = _state.asStateFlow()

    init {
        viewModelScope.launch {
            repository.observeGroup(groupId).collect { group ->
                _state.value = _state.value.copy(group = group)
            }
        }
        refresh()
    }

    fun refresh() {
        viewModelScope.launch {
            operationResult { repository.refreshGroup(groupId) }
                .onFailure { _state.value = _state.value.copy(error = it.message) }
        }
    }

    /**
     * 打开邀请面板：先清掉上一轮的提示和搜索词，再拉一次候选人。
     * 邀请按人进行，邮箱只在内部使用，用户只需要认出昵称。
     */
    fun openInvitePicker() {
        _state.value = _state.value.copy(inviteQuery = "", notice = null, error = null)
        loadInviteCandidates()
    }

    fun updateInviteQuery(value: String) {
        _state.value = _state.value.copy(inviteQuery = value)
    }

    fun loadInviteCandidates() {
        if (_state.value.inviteCandidatesLoading) return
        viewModelScope.launch {
            _state.value = _state.value.copy(inviteCandidatesLoading = true, inviteCandidatesError = null)
            val result = operationResult { repository.inviteCandidates(groupId) }
            _state.value = _state.value.copy(
                inviteCandidatesLoading = false,
                // 读取失败时保留上一次的列表，用户还能看到上一次的结果而不是整屏空白。
                inviteCandidates = result.getOrDefault(_state.value.inviteCandidates),
                inviteCandidatesError = result.exceptionOrNull()?.let {
                    it.message ?: "读取可邀请成员失败，请重试。"
                },
            )
        }
    }

    fun invite(user: UserOption) {
        val email = user.email.trim()
        if (email.isEmpty()) {
            _state.value = _state.value.copy(error = "这个成员没有可用的邮箱，换一个人试试。")
            return
        }
        run("已邀请 " + inviteLabel(user)) {
            repository.invite(groupId, email)
            // 邀请成功就把这个人从候选里拿掉，避免同一个名字被重复点。
            _state.value = _state.value.copy(
                inviteCandidates = _state.value.inviteCandidates.filterNot { it.id == user.id },
            )
        }
    }

    fun rename(name: String) {
        if (name.isBlank()) return
        run("改名成功") { repository.renameGroup(groupId, name.trim()) }
    }

    fun setMuted(muted: Boolean) {
        run(if (muted) "已静音" else "已取消静音") { repository.setMuted(groupId, muted) }
    }

    fun setArchived(archived: Boolean) {
        run(if (archived) "已归档" else "已取消归档") { repository.setArchived(groupId, archived) }
    }

    fun setRole(userId: String, role: String) {
        run("角色已更新") { repository.updateMemberRole(groupId, userId, role) }
    }

    fun removeMember(userId: String) {
        run("已移除成员") { repository.removeMember(groupId, userId) }
    }

    fun uploadIcon(uri: android.net.Uri) = run("图标已更新") {
        val bytes = files.readBytes(uri) ?: error("图片太大或读取失败，请换一张小于 5MB 的图片。")
        val mime = files.describe(uri)?.mimeType ?: "image/png"
        repository.uploadServerIcon(groupId, bytes, mime)
    }

    fun leave() {
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, error = null)
            operationResult { repository.leave(groupId) }
                .onSuccess { _state.value = _state.value.copy(busy = false, leftGroup = true) }
                .onFailure { _state.value = _state.value.copy(busy = false, error = it.message) }
        }
    }

    private fun run(notice: String, block: suspend () -> Unit) {
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, error = null, notice = null)
            operationResult { block() }
                .onSuccess { _state.value = _state.value.copy(busy = false, notice = notice) }
                .onFailure { _state.value = _state.value.copy(busy = false, error = it.message) }
        }
    }
}

/** 邀请面板上的显示名：有昵称就用昵称，没有才退回邮箱。 */
internal fun inviteLabel(user: UserOption): String =
    user.displayName?.trim().orEmpty().ifEmpty { user.email.trim() }.ifEmpty { "这个成员" }

/**
 * 候选人的匹配规则：昵称优先、邮箱兜底，空查询返回全部。
 * 排序稳定——昵称前缀命中排最前，只命中邮箱的排最后，方便用户直接往下点。
 */
internal fun matchInviteCandidates(candidates: List<UserOption>, query: String): List<UserOption> {
    val needle = query.trim().lowercase()
    if (needle.isEmpty()) return candidates
    return candidates
        .mapNotNull { candidate ->
            val name = candidate.displayName?.trim().orEmpty().lowercase()
            val email = candidate.email.lowercase()
            val rank = when {
                name.startsWith(needle) -> 0
                name.contains(needle) -> 1
                email.startsWith(needle) -> 2
                email.contains(needle) -> 3
                else -> null
            }
            rank?.let { it to candidate }
        }
        .sortedBy { it.first }
        .map { it.second }
}

fun groupSettingsViewModelFactory(
    container: AppContainer,
    groupId: String,
): androidx.lifecycle.ViewModelProvider.Factory = object : androidx.lifecycle.ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T =
        GroupSettingsViewModel(
            container.groups,
            container.files,
            (container.session.state.value as? SessionState.LoggedIn)?.user?.id,
            groupId,
        ) as T
}

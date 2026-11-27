package com.sekerchat.android.feature.extra

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sekerchat.android.core.data.AppContainer
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.time.Instant

/** Default lifetime offered by the UI; the server itself defaults to the same three days. */
private const val DEFAULT_SHARE_EXPIRY_DAYS = 3

data class FileShareUiState(
    val loading: Boolean = true,
    val busy: Boolean = false,
    val error: String? = null,
    val notice: String? = null,
    val share: ManagedFileShare? = null,
    val password: String = "",
    /** Expiry chosen in the UI; the server stores the absolute instant this becomes on save. */
    val expiryDays: Int = DEFAULT_SHARE_EXPIRY_DAYS,
) {
    val exists: Boolean get() = share?.exists == true
}

/**
 * Public share link for one channel file.
 *
 * The link is a web URL, not an app deep link: it is meant to be pasted into a chat, and the
 * password is forwarded separately. The server hands both back in the clear to the owner, which is
 * exactly what the copy buttons need.
 */
class FileShareViewModel(
    private val container: AppContainer,
    private val groupId: String,
    private val fileId: String,
) : ViewModel() {

    private val api: FileShareApi by lazy { container.client.service(FileShareApi::class.java) }

    private val _state = MutableStateFlow(FileShareUiState())
    val state: StateFlow<FileShareUiState> = _state.asStateFlow()

    init {
        load()
    }

    fun load() {
        viewModelScope.launch {
            _state.value = _state.value.copy(loading = true, error = null)
            runCatching {
                requestJson { api.share(groupId, fileId) }.toManagedFileShare()
            }.onSuccess { share ->
                _state.value = _state.value.copy(
                    loading = false,
                    share = share,
                    // A draft arrives with a server-generated password the owner can keep as-is.
                    password = _state.value.password.ifBlank { share.password },
                    error = null,
                )
            }.onFailure { error ->
                _state.value = _state.value.copy(
                    loading = false,
                    error = error.message ?: "分享信息加载失败，请重试。",
                )
            }
        }
    }

    fun setPassword(value: String) {
        _state.value = _state.value.copy(password = value, error = null)
    }

    fun setExpiryDays(days: Int) {
        if (days <= 0) return
        _state.value = _state.value.copy(expiryDays = days, error = null)
    }

    /** Creates the link, or updates password/expiry of the existing one (`PATCH .../share`). */
    fun createOrSave() {
        if (_state.value.busy) return
        val password = validatedPassword() ?: return
        val existed = _state.value.exists
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, error = null, notice = null)
            runCatching {
                requestJson {
                    api.save(groupId, fileId, fileShareBody(password, expiresAtFor(_state.value.expiryDays)))
                }.toManagedFileShare()
            }.onSuccess { share ->
                _state.value = _state.value.copy(
                    busy = false,
                    share = share,
                    password = share.password,
                    notice = if (existed) "分享链接已更新。" else "分享链接已创建。",
                )
            }.onFailure { error ->
                _state.value = _state.value.copy(
                    busy = false,
                    error = error.message ?: "保存分享链接失败，请重试。",
                )
            }
        }
    }

    /** Rotates the public token (`POST .../share/rotate`); previously shared links stop working. */
    fun rotate() {
        if (_state.value.busy) return
        if (!_state.value.exists) {
            _state.value = _state.value.copy(error = "还没有分享链接，先创建一条。")
            return
        }
        val password = validatedPassword() ?: return
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, error = null, notice = null)
            runCatching {
                requestJson { api.rotate(groupId, fileId, fileShareBody(password, expiresAt = null)) }
                    .toManagedFileShare()
            }.onSuccess { share ->
                _state.value = _state.value.copy(
                    busy = false,
                    share = share,
                    password = share.password,
                    notice = "链接已重置，旧链接立即失效。",
                )
            }.onFailure { error ->
                _state.value = _state.value.copy(
                    busy = false,
                    error = error.message ?: "重置链接失败，请重试。",
                )
            }
        }
    }

    /** Revokes the link entirely; the file stays in the channel. */
    fun revoke() {
        if (_state.value.busy) return
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, error = null, notice = null)
            runCatching { api.revoke(groupId, fileId) }
                .onSuccess {
                    load()
                    _state.value = _state.value.copy(busy = false, notice = "分享已撤销。")
                }
                .onFailure { error ->
                    _state.value = _state.value.copy(
                        busy = false,
                        error = error.message ?: "撤销失败，请重试。",
                    )
                }
        }
    }

    /** Fills a random 16-character password that satisfies the server policy. */
    fun generatePassword() {
        val random = java.security.SecureRandom()
        val upper = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
        val lower = "abcdefghijklmnopqrstuvwxyz"
        val digits = "0123456789"
        val all = upper + lower + digits
        val chars = mutableListOf(
            upper[random.nextInt(upper.length)],
            lower[random.nextInt(lower.length)],
            digits[random.nextInt(digits.length)],
        )
        while (chars.size < 16) chars.add(all[random.nextInt(all.length)])
        chars.shuffle(random)
        _state.value = _state.value.copy(password = chars.joinToString(""))
    }

    fun clearNotice() {
        if (_state.value.notice != null) _state.value = _state.value.copy(notice = null)
    }

    /** ISO instant the current [FileShareUiState.expiryDays] selection will be saved as. */
    fun previewExpiresAt(): String = expiresAtFor(_state.value.expiryDays)

    /**
     * Mirrors the server's policy (`MANAGED_FILE_SHARE_PASSWORD_PATTERN`) so the user gets the rule
     * before a round trip instead of a 400.
     */
    private fun validatedPassword(): String? {
        val password = _state.value.password.trim()
        if (!MANAGED_SHARE_PASSWORD.matches(password)) {
            _state.value = _state.value.copy(
                error = "密码需为 12-64 位字母和数字，且同时包含大写、小写和数字。",
            )
            return null
        }
        return password
    }

    private fun expiresAtFor(days: Int): String =
        Instant.now().plusSeconds(days.toLong() * SECONDS_PER_DAY).toString()

    private companion object {
        const val SECONDS_PER_DAY = 86_400L
        val MANAGED_SHARE_PASSWORD = Regex("^(?=.*[A-Z])(?=.*[a-z])(?=.*\\d)[A-Za-z\\d]{12,64}$")
    }
}

fun fileShareViewModelFactory(
    container: AppContainer,
    groupId: String,
    fileId: String,
): androidx.lifecycle.ViewModelProvider.Factory =
    object : androidx.lifecycle.ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T =
            FileShareViewModel(container, groupId, fileId) as T
    }

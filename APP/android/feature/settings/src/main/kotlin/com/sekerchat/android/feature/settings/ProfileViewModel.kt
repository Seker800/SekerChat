package com.sekerchat.android.feature.settings

import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.data.SessionState
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.temporal.ChronoUnit

data class ProfileUiState(
    val displayName: String = "",
    val avatarUrl: String? = null,
    val email: String = "",
    val dndUntil: String? = null,
    val dndChoice: DndChoice = DndChoice.Off,
    val saving: Boolean = false,
    val error: String? = null,
    val saved: Boolean = false,
    val uploading: Boolean = false,
)

/** DND presets the user can pick; "off" clears the field. */
enum class DndChoice(val label: String, val hours: Long?) {
    Off("关闭", null),
    OneHour("1 小时", 1),
    FourHours("4 小时", 4),
    Today("今天结束", null),
    ;

    fun until(now: Instant = Instant.now()): String? = when (this) {
        Off -> null
        OneHour -> now.plus(1, ChronoUnit.HOURS).toString()
        FourHours -> now.plus(4, ChronoUnit.HOURS).toString()
        Today -> now.truncatedTo(ChronoUnit.DAYS).plus(1, ChronoUnit.DAYS).minusSeconds(1).toString()
    }
}

class ProfileViewModel(private val container: AppContainer) : ViewModel() {
    private val _state = MutableStateFlow(ProfileUiState())
    val state: StateFlow<ProfileUiState> = _state.asStateFlow()

    init {
        val user = (container.session.state.value as? SessionState.LoggedIn)?.user
        _state.value = _state.value.copy(
            displayName = user?.displayName.orEmpty(),
            avatarUrl = user?.avatarUrl,
            email = user?.email.orEmpty(),
            dndUntil = user?.dndUntil,
            dndChoice = user?.dndUntil?.let(::choiceFor) ?: DndChoice.Off,
        )
    }

    /** Maps a stored deadline back onto the closest preset so a chip stays highlighted. */
    private fun choiceFor(raw: String): DndChoice {
        val remaining = runCatching { java.time.Duration.between(Instant.now(), Instant.parse(raw)) }
            .getOrNull() ?: return DndChoice.Off
        if (remaining.isNegative || remaining.isZero) return DndChoice.Off
        return when {
            remaining <= java.time.Duration.ofHours(2) -> DndChoice.OneHour
            remaining <= java.time.Duration.ofHours(6) -> DndChoice.FourHours
            else -> DndChoice.Today
        }
    }

    fun updateName(value: String) {
        _state.value = _state.value.copy(displayName = value, saved = false)
    }

    fun setDnd(choice: DndChoice) {
        _state.value = _state.value.copy(
            dndChoice = choice,
            dndUntil = choice.until(),
            saved = false,
        )
    }

    fun uploadAvatar(uri: Uri) {
        viewModelScope.launch {
            _state.value = _state.value.copy(uploading = true, error = null)
            container.profile.uploadAvatar(uri)
                .onSuccess { url -> _state.value = _state.value.copy(avatarUrl = url) }
                .onFailure { error ->
                    _state.value = _state.value.copy(error = error.message ?: "头像上传失败。")
                }
            _state.value = _state.value.copy(uploading = false)
        }
    }

    fun save() {
        viewModelScope.launch {
            _state.value = _state.value.copy(saving = true, error = null)
            container.profile.updateProfile(
                displayName = _state.value.displayName.trim().takeIf { it.isNotEmpty() },
                dndUntil = _state.value.dndUntil,
            )
                .onSuccess { user ->
                    _state.value = _state.value.copy(
                        saving = false,
                        saved = true,
                        displayName = user.displayName.orEmpty(),
                        dndUntil = user.dndUntil,
                    )
                }
                .onFailure { error ->
                    _state.value = _state.value.copy(
                        saving = false,
                        error = error.message ?: "保存失败，请重试。",
                    )
                }
        }
    }

    fun clearError() {
        _state.value = _state.value.copy(error = null)
    }
}

fun profileViewModelFactory(container: AppContainer): androidx.lifecycle.ViewModelProvider.Factory =
    object : androidx.lifecycle.ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T =
            ProfileViewModel(container) as T
    }

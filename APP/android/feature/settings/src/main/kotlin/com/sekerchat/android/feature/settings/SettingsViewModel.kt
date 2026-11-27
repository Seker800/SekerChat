package com.sekerchat.android.feature.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.data.SessionState
import com.sekerchat.android.core.model.AppDevice
import com.sekerchat.android.core.model.CurrentUser
import com.sekerchat.android.core.model.ThemeMode
import com.sekerchat.android.core.network.apiCall
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class SettingsUiState(
    val user: CurrentUser? = null,
    val serverUrl: String = "",
    val themeMode: ThemeMode = ThemeMode.System,
    val notificationsEnabled: Boolean = true,
    val devices: List<AppDevice> = emptyList(),
    val busy: Boolean = false,
    val error: String? = null,
    val signedOut: Boolean = false,
)

class SettingsViewModel(private val container: AppContainer) : ViewModel() {

    private val _state = MutableStateFlow(SettingsUiState(serverUrl = container.address.origin))
    val state: StateFlow<SettingsUiState> = _state.asStateFlow()

    init {
        viewModelScope.launch {
            container.settings.themeMode.collect { mode ->
                _state.value = _state.value.copy(themeMode = mode)
            }
        }
        viewModelScope.launch {
            container.settings.notificationsEnabled.collect { enabled ->
                _state.value = _state.value.copy(notificationsEnabled = enabled)
            }
        }
        viewModelScope.launch {
            container.session.state.collect { session ->
                if (session is SessionState.LoggedIn) {
                    _state.value = _state.value.copy(user = session.user)
                }
            }
        }
        loadDevices()
    }

    fun setTheme(mode: ThemeMode) {
        viewModelScope.launch { container.settings.setThemeMode(mode) }
    }

    fun setNotificationsEnabled(enabled: Boolean) {
        viewModelScope.launch { container.settings.setNotificationsEnabled(enabled) }
    }

    fun loadDevices() {
        viewModelScope.launch {
            runCatching { apiCall { container.client.api().listAppDevices() } }
                .onSuccess { devices -> _state.value = _state.value.copy(devices = devices) }
                .onFailure { error ->
                    // Listing devices is optional; never block settings on it.
                    _state.value = _state.value.copy(error = null)
                }
        }
    }

    fun revokeDevice(deviceId: String) {
        viewModelScope.launch {
            runCatching { apiCall { container.client.api().revokeAppDevice(deviceId) } }
                .onSuccess { loadDevices() }
                .onFailure { error ->
                    _state.value = _state.value.copy(error = error.message ?: "撤销失败。")
                }
        }
    }

    fun signOut() {
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true)
            container.signOut()
            _state.value = _state.value.copy(busy = false, signedOut = true)
        }
    }
}

fun settingsViewModelFactory(container: AppContainer): androidx.lifecycle.ViewModelProvider.Factory =
    object : androidx.lifecycle.ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T =
            SettingsViewModel(container) as T
    }

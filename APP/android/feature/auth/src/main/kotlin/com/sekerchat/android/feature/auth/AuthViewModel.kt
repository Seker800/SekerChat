package com.sekerchat.android.feature.auth

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.network.NetworkException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class AuthUiState(
    val serverUrl: String = "",
    val serverReady: Boolean = false,
    val email: String = "",
    val password: String = "",
    val usePassword: Boolean = true,
    val code: String = "",
    val codeRequested: Boolean = false,
    val debugCode: String? = null,
    val busy: Boolean = false,
    val error: String? = null,
)

/** Server address + sign-in. Password is the default; the code flow only needs a mail server. */
class AuthViewModel(private val container: AppContainer) : ViewModel() {

    private val _state = MutableStateFlow(AuthUiState(serverUrl = container.address.origin))
    val state: StateFlow<AuthUiState> = _state.asStateFlow()

    fun updateServer(raw: String) {
        _state.value = _state.value.copy(serverUrl = raw, error = null)
    }

    fun confirmServer() {
        if (_state.value.busy) return
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, error = null)
            val result = container.session.configureServer(_state.value.serverUrl)
            _state.value = result.fold(
                onSuccess = { origin ->
                    _state.value.copy(serverUrl = origin, serverReady = true, busy = false, error = null)
                },
                onFailure = { error ->
                    _state.value.copy(busy = false, error = error.message ?: "地址不可用。")
                },
            )
        }
    }

    fun updateEmail(value: String) {
        _state.value = _state.value.copy(email = value, error = null)
    }

    fun setUsePassword(value: Boolean) {
        _state.value = _state.value.copy(usePassword = value, error = null)
    }

    fun updatePassword(value: String) {
        _state.value = _state.value.copy(password = value, error = null)
    }

    /** Email + password: the only mode that works on a server without a mail transport. */
    fun loginWithPassword() {
        val email = _state.value.email.trim()
        val password = _state.value.password
        if (email.isEmpty() || password.isEmpty() || _state.value.busy) return
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, error = null)
            runCatching { container.session.loginWithPassword(email, password) }
                .onSuccess { _state.value = _state.value.copy(busy = false, error = null) }
                .onFailure { error ->
                    _state.value = _state.value.copy(busy = false, error = error.displayMessage())
                }
        }
    }

    fun updateCode(value: String) {
        _state.value = _state.value.copy(code = value.filter { it.isDigit() }.take(8), error = null)
    }

    fun requestCode() {
        val email = _state.value.email.trim()
        if (email.isEmpty() || _state.value.busy) return
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, error = null)
            runCatching { container.session.requestCode(email) }
                .onSuccess { debug ->
                    _state.value = _state.value.copy(
                        busy = false,
                        codeRequested = true,
                        debugCode = debug,
                        error = null,
                    )
                }
                .onFailure { error -> _state.value = _state.value.copy(busy = false, error = error.displayMessage()) }
        }
    }

    fun verify() {
        val email = _state.value.email.trim()
        val code = _state.value.code.trim()
        if (email.isEmpty() || code.isEmpty() || _state.value.busy) return
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, error = null)
            runCatching { container.session.verifyCode(email, code) }
                .onSuccess { _state.value = _state.value.copy(busy = false, error = null) }
                .onFailure { error -> _state.value = _state.value.copy(busy = false, error = error.displayMessage()) }
        }
    }
}

internal fun Throwable.displayMessage(): String = when (this) {
    is NetworkException -> message ?: "网络连接失败。"
    else -> message?.takeIf { it.isNotBlank() } ?: "操作失败，请重试。"
}

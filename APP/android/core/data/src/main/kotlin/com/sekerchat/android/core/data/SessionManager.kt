package com.sekerchat.android.core.data

import com.sekerchat.android.core.database.CurrentUserEntity
import com.sekerchat.android.core.database.SekerChatDatabase
import com.sekerchat.android.core.model.AppDeviceRequest
import com.sekerchat.android.core.model.CurrentUser
import com.sekerchat.android.core.model.PasswordLoginRequest
import com.sekerchat.android.core.model.TokenSession
import com.sekerchat.android.core.model.EmailRequest
import com.sekerchat.android.core.model.VerifyCodeRequest
import com.sekerchat.android.core.network.ApiException
import com.sekerchat.android.core.network.SekerChatClient
import com.sekerchat.android.core.network.ServerAddress
import com.sekerchat.android.core.network.SessionStore
import com.sekerchat.android.core.network.apiCall
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.firstOrNull
import kotlinx.coroutines.withContext
import okhttp3.Request

sealed interface SessionState {
    data object Loading : SessionState
    data object NeedsServer : SessionState
    data object LoggedOut : SessionState
    data class LoggedIn(val user: CurrentUser) : SessionState
}

/**
 * Owns "who is signed in and where".
 *
 * Nothing else in the app reads tokens directly; screens observe [state] and call the verbs here.
 */
class SessionManager(
    private val address: ServerAddress,
    private val client: SekerChatClient,
    private val store: SessionStore,
    private val settings: SettingsStore,
    private val database: SekerChatDatabase,
    private val deviceName: String,
    private val clearAccountData: suspend () -> Unit,
) {
    private val _state = MutableStateFlow<SessionState>(SessionState.Loading)
    val state: StateFlow<SessionState> = _state.asStateFlow()

    private val _serverUrl = MutableStateFlow("")
    val serverUrl: StateFlow<String> = _serverUrl.asStateFlow()

    suspend fun bootstrap() {
        val saved = settings.currentServerUrl()
        if (saved.isBlank()) {
            _state.value = SessionState.NeedsServer
            return
        }
        address.update(saved)
        _serverUrl.value = address.origin

        if (store.accessToken().isNullOrBlank()) {
            _state.value = SessionState.LoggedOut
            return
        }

        val user = try {
            apiCall { client.api().currentUser() }
        } catch (error: ApiException) {
            if (error.status != 401) {
                // The server did not reject us; we are just offline. Keep the session.
                restoreFromCache()
                return
            }
            val refreshed = withContext(Dispatchers.IO) { client.refreshBlocking() }
            if (!refreshed) {
                endSession()
                return
            }
            try {
                apiCall { client.api().currentUser() }
            } catch (second: ApiException) {
                if (second.status == 401) {
                    endSession()
                } else {
                    restoreFromCache()
                }
                return
            } catch (_: Exception) {
                restoreFromCache()
                return
            }
        } catch (_: Exception) {
            restoreFromCache()
            return
        }

        cacheUser(user)
        _state.value = SessionState.LoggedIn(user)
    }

    /**
     * Offline start: the cached identity is enough to browse cached conversations.
     * Tokens are kept so the session recovers as soon as the network returns.
     */
    private suspend fun restoreFromCache() {
        val cached = database.currentUserDao().observe().firstOrNull()
        _state.value = if (cached == null) {
            SessionState.LoggedOut
        } else {
            SessionState.LoggedIn(
                CurrentUser(
                    id = cached.id,
                    email = cached.email,
                    displayName = cached.displayName,
                    avatarUrl = cached.avatarUrl,
                    role = cached.role,
                ),
            )
        }
    }

    /** Validates and saves a new server address. Returns the normalised origin. */
    suspend fun configureServer(raw: String): Result<String> {
        val origin = ServerAddress.normalize(raw)
        if (origin.isEmpty()) return Result.failure(IllegalArgumentException("请填写服务器地址。"))

        // Blocking call: never run it on the main thread.
        val reachable = withContext(Dispatchers.IO) {
            runCatching {
                val request = Request.Builder().url("$origin/api/health").get().build()
                client.bareClient.newCall(request).execute().use { it.isSuccessful }
            }.getOrDefault(false)
        }
        if (!reachable) {
            return Result.failure(IllegalStateException("连不上这个地址，请确认地址和网络。"))
        }

        address.update(origin)
        settings.setServerUrl(origin)
        _serverUrl.value = origin
        return Result.success(origin)
    }

    /** Returns the development code when the backend exposes it (local development only). */
    suspend fun requestCode(email: String): String? = apiCall {
        client.api().requestCode(EmailRequest(email.trim())).debugCode
    }

    /** Email + password, the same flow the web client uses. Works without any mail transport. */
    suspend fun loginWithPassword(email: String, password: String) {
        val session = apiCall {
            client.api().passwordLogin(PasswordLoginRequest(email.trim(), password))
        }
        finishSignIn(session)
    }

    suspend fun verifyCode(email: String, code: String) {
        val session = apiCall {
            client.api().verifyCode(VerifyCodeRequest(email.trim(), code.trim()))
        }
        finishSignIn(session)
    }

    private suspend fun finishSignIn(session: TokenSession) {
        // Explicit authentication may switch accounts or servers after an expired login.
        store.clear()
        clearAccountData()
        store.saveTokens(session.accessToken, session.refreshToken)
        ensureAppDevice()

        val user = runCatching { apiCall { client.api().currentUser() } }.getOrElse {
            CurrentUser(
                id = session.user.id,
                email = session.user.email,
                displayName = session.user.displayName,
                role = session.user.role,
            )
        }
        cacheUser(user)
        _state.value = SessionState.LoggedIn(user)
    }

    /**
     * The realtime socket and the pull fallback are both device-credential endpoints, so every
     * signed-in device gets its own revocable token.
     */
    suspend fun ensureAppDevice(): String? {
        val generation = store.generation
        store.appDeviceToken()?.takeIf { it.isNotBlank() }?.let { return it }
        return runCatching {
            val session = apiCall { client.api().registerAppDevice(AppDeviceRequest(deviceName)) }
            synchronized(store) {
                if (generation != store.generation) return null
                store.saveAppDeviceToken(session.deviceToken)
                session.deviceToken
            }
        }.getOrNull()
    }

    suspend fun signOut() {
        val refresh = store.refreshToken()
        if (!refresh.isNullOrBlank()) {
            runCatching {
                apiCall {
                    client.api().logout(com.sekerchat.android.core.model.RefreshTokenRequest(refresh))
                }
            }
        }
        endSession()
    }

    private suspend fun endSession() = withContext(NonCancellable) {
        store.clear()
        try {
            clearAccountData()
        } finally {
            _state.value = SessionState.LoggedOut
        }
    }

    /** Applies a locally-updated profile (name, avatar, DND) without re-authenticating. */
    suspend fun updateUser(user: CurrentUser) {
        cacheUser(user)
        _state.value = SessionState.LoggedIn(user)
    }

    private suspend fun cacheUser(user: CurrentUser) {
        database.currentUserDao().upsert(
            CurrentUserEntity(
                id = user.id,
                email = user.email,
                displayName = user.displayName,
                avatarUrl = user.avatarUrl,
                role = user.role,
            ),
        )
    }
}

/** Narrow helper so callers can distinguish "auth is gone" from "network is down". */
fun Throwable.isUnauthorized(): Boolean = this is ApiException && status == 401

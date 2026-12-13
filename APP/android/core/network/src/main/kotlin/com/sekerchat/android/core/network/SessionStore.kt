package com.sekerchat.android.core.network

/**
 * Credential boundary owned by the app.
 *
 * Browser sessions use HttpOnly cookies and never reach this process; the app only ever holds
 * explicit tokens, so every consumer here is a bearer/devide-credential client by construction.
 */
interface SessionStore {
    /** Changes on logout or explicit account switch, never during token rotation. */
    val generation: Long
    fun accessToken(): String?
    fun refreshToken(): String?
    fun appDeviceToken(): String?

    fun saveTokens(accessToken: String, refreshToken: String)
    fun saveAppDeviceToken(deviceToken: String)
    fun clear()
}

/** In-memory store used by tests and as the default before persistent storage is bound. */
class InMemorySessionStore(
    private var access: String? = null,
    private var refresh: String? = null,
    private var device: String? = null,
) : SessionStore {
    @Volatile
    override var generation = 0L
        private set

    override fun accessToken(): String? = access
    override fun refreshToken(): String? = refresh
    override fun appDeviceToken(): String? = device

    @Synchronized
    override fun saveTokens(accessToken: String, refreshToken: String) {
        access = accessToken
        refresh = refreshToken
    }

    @Synchronized
    override fun saveAppDeviceToken(deviceToken: String) {
        device = deviceToken
    }

    @Synchronized
    override fun clear() {
        generation++
        access = null
        refresh = null
        device = null
    }
}

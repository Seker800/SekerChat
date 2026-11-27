package com.sekerchat.android.core.network

/**
 * Where the app talks to.
 *
 * The user enters the site origin (for example `https://im.example.com`); the API lives under
 * `/api` and the realtime socket under `/realtime`, matching the web client.
 */
class ServerAddress(initial: String = "") {

    @Volatile
    var origin: String = normalize(initial)
        private set

    val apiBaseUrl: String get() = if (origin.isEmpty()) "" else "$origin/api/"

    val realtimeUrl: String
        get() {
            if (origin.isEmpty()) return ""
            val ws = when {
                origin.startsWith("https://") -> "wss://" + origin.removePrefix("https://")
                origin.startsWith("http://") -> "ws://" + origin.removePrefix("http://")
                else -> "wss://$origin"
            }
            return "$ws/realtime"
        }

    fun update(raw: String): String {
        origin = normalize(raw)
        return origin
    }

    fun isConfigured(): Boolean = origin.isNotEmpty()

    companion object {
        /** Accepts bare hosts, trailing slashes, and pasted deep links; keeps scheme + authority only. */
        fun normalize(raw: String): String {
            val trimmed = raw.trim()
            if (trimmed.isEmpty()) return ""
            val withScheme = if (trimmed.contains("://")) trimmed else "https://$trimmed"
            val withoutQuery = withScheme.substringBefore('?').substringBefore('#')
            val trimmedSlash = withoutQuery.trimEnd('/')
            return if (trimmedSlash.endsWith("/api")) trimmedSlash.removeSuffix("/api") else trimmedSlash
        }
    }
}

package com.sekerchat.android.core.network

import com.sekerchat.android.core.model.SekerChatJson
import com.sekerchat.android.core.model.TokenSession
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.Authenticator
import okhttp3.Route
import retrofit2.Retrofit
import java.util.concurrent.TimeUnit

private const val JSON_MEDIA_TYPE = "application/json; charset=utf-8"
private const val BEARER_PREFIX = "Bearer "

/**
 * Owns the one OkHttp/Retrofit stack the app talks through.
 *
 * Two clients exist on purpose:
 * - [rawClient] carries the bearer header and the refresh authenticator;
 * - the refresh itself uses a bare client so a 401 loop can never recurse.
 */
class SekerChatClient(
    val address: ServerAddress,
    private val session: SessionStore,
    private val json: Json = SekerChatJson,
) {
    private val timeouts = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)

    /** No auth interceptor: used for token refresh and for signed object-storage URLs. */
    val bareClient: OkHttpClient = timeouts.build()

    /** Everything the app calls goes through here. */
    val rawClient: OkHttpClient = timeouts
        .addInterceptor { chain ->
            val token = session.accessToken()
            val request = if (token.isNullOrBlank()) {
                chain.request()
            } else {
                chain.request().newBuilder().header("Authorization", BEARER_PREFIX + token).build()
            }
            chain.proceed(request)
        }
        .authenticator(RefreshAuthenticator(session, address, json, bareClient))
        .build()

    @Volatile
    private var apiOrigin: String? = null

    @Volatile
    private var cachedApi: SekerChatApi? = null

    fun api(): SekerChatApi {
        val origin = address.origin
        check(origin.isNotEmpty()) { "服务器地址尚未配置。" }
        val current = cachedApi
        if (current != null && apiOrigin == origin) return current

        return synchronized(this) {
            val again = cachedApi
            if (again != null && apiOrigin == origin) {
                again
            } else {
                val created = build(origin)
                cachedApi = created
                apiOrigin = origin
                created
            }
        }
    }

    private fun build(origin: String): SekerChatApi = retrofit(origin).create(SekerChatApi::class.java)

    /**
     * Builds a secondary service (one interface per feature area) on the same authenticated stack,
     * so feature modules can own their endpoints without growing one giant interface.
     */
    fun <T> service(clazz: Class<T>): T {
        val origin = address.origin
        check(origin.isNotEmpty()) { "服务器地址尚未配置。" }
        return retrofit(origin).create(clazz)
    }

    private fun retrofit(origin: String): Retrofit = Retrofit.Builder()
        .baseUrl("$origin/api/")
        .client(rawClient)
        .addConverterFactory(KotlinxJsonConverterFactory(json, JSON_MEDIA_TYPE.toMediaType()))
        .build()

    /** Exchanges the stored refresh token for a new pair. Returns false when refresh is impossible. */
    fun refreshBlocking(): Boolean {
        val refreshToken = session.refreshToken() ?: return false
        val origin = address.origin
        if (origin.isEmpty()) return false

        val body = json.encodeToString(
            com.sekerchat.android.core.model.RefreshTokenRequest.serializer(),
            com.sekerchat.android.core.model.RefreshTokenRequest(refreshToken),
        ).toRequestBody(JSON_MEDIA_TYPE.toMediaType())

        val request = Request.Builder()
            .url("${origin}/api/auth/token/refresh")
            .post(body)
            .build()

        return runCatching {
            bareClient.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return false
                val payload = response.body.string()
                val refreshed = json.decodeFromString(TokenSession.serializer(), payload)
                session.saveTokens(refreshed.accessToken, refreshed.refreshToken)
                true
            }
        }.getOrDefault(false)
    }
}

/**
 * Refreshes once per 401 burst and replays the request with the new access token.
 *
 * A second 401 after a fresh refresh means the session is genuinely gone, so the request is
 * returned without a token and the caller surfaces an auth failure.
 */
private class RefreshAuthenticator(
    private val session: SessionStore,
    private val address: ServerAddress,
    private val json: Json,
    private val bareClient: OkHttpClient,
) : Authenticator {

    private val lock = Any()

    override fun authenticate(route: Route?, response: Response): Request? {
        val usedToken = response.request.header("Authorization")?.removePrefix(BEARER_PREFIX) ?: return null
        if (responseCount(response) >= 2) return null

        val current = session.accessToken()
        if (!current.isNullOrBlank() && current != usedToken) {
            return response.request.newBuilder().header("Authorization", BEARER_PREFIX + current).build()
        }

        val refreshToken = session.refreshToken() ?: return null

        val fresh = synchronized(lock) {
            val latest = session.accessToken()
            if (!latest.isNullOrBlank() && latest != usedToken) {
                latest
            } else {
                exchange(refreshToken)
            }
        } ?: return null

        return response.request.newBuilder().header("Authorization", BEARER_PREFIX + fresh).build()
    }

    private fun exchange(refreshToken: String): String? {
        val origin = address.origin
        if (origin.isEmpty()) return null
        val body = json.encodeToString(
            com.sekerchat.android.core.model.RefreshTokenRequest.serializer(),
            com.sekerchat.android.core.model.RefreshTokenRequest(refreshToken),
        ).toRequestBody(JSON_MEDIA_TYPE.toMediaType())
        val request = Request.Builder()
            .url("${origin}/api/auth/token/refresh")
            .post(body)
            .build()
        return runCatching {
            bareClient.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return null
                val refreshed = json.decodeFromString(TokenSession.serializer(), response.body.string())
                session.saveTokens(refreshed.accessToken, refreshed.refreshToken)
                refreshed.accessToken
            }
        }.getOrNull()
    }

    private fun responseCount(response: Response): Int {
        var count = 1
        var prior = response.priorResponse
        while (prior != null) {
            count += 1
            prior = prior.priorResponse
        }
        return count
    }
}

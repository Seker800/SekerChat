package com.sekerchat.android.core.network

import com.sekerchat.android.core.model.SekerChatJson
import com.sekerchat.android.core.model.TokenSession
import kotlinx.serialization.json.Json
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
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

private data class SessionGeneration(val value: Long)

fun ServerAddress.owns(url: HttpUrl): Boolean {
    val base = origin.toHttpUrlOrNull() ?: return false
    return url.username.isEmpty() && url.password.isEmpty() &&
        url.scheme == base.scheme && url.host == base.host && url.port == base.port
}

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

    private val refresh = RefreshAuthenticator(session, address, json, bareClient)

    /** Everything the app calls goes through here. */
    val rawClient: OkHttpClient = timeouts
        .addInterceptor { chain ->
            val request = chain.request()
            val builder = request.newBuilder().removeHeader("Authorization")
            if (address.owns(request.url)) {
                synchronized(session) {
                    val token = session.accessToken()
                    if (!token.isNullOrBlank()) {
                        builder.tag(SessionGeneration::class.java, SessionGeneration(session.generation))
                        builder.header("Authorization", BEARER_PREFIX + token)
                    }
                }
            }
            chain.proceed(builder.build())
        }
        .authenticator(refresh)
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
    fun refreshBlocking(): Boolean = refresh.rotate(session.generation, address.origin, null) != null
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

        val generation = response.request.tag(SessionGeneration::class.java) ?: return null
        val origin = address.origin
        if (!address.owns(response.request.url)) return null
        val fresh = rotate(generation.value, origin, usedToken) ?: return null
        return response.request.newBuilder().header("Authorization", BEARER_PREFIX + fresh).build()
    }

    fun rotate(generation: Long, origin: String, usedToken: String?): String? = synchronized(lock) {
        val refreshToken = synchronized(session) {
            if (generation != session.generation || origin.isEmpty() || origin != address.origin) return null
            if (usedToken != null) {
                val current = session.accessToken() ?: return null
                if (current != usedToken) return current
            }
            session.refreshToken() ?: return null
        }
        val refreshed = exchange(origin, refreshToken) ?: return null
        synchronized(session) {
            if (session.generation != generation || address.origin != origin) return null
            session.saveTokens(refreshed.accessToken, refreshed.refreshToken)
            refreshed.accessToken
        }
    }

    private fun exchange(origin: String, refreshToken: String): TokenSession? {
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
                json.decodeFromString(TokenSession.serializer(), response.body.string())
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

package com.sekerchat.android.core.network

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive
import retrofit2.HttpException
import java.io.IOException

/** Error surface shared by every repository. `message` is safe to show to the user. */
class ApiException(
    val status: Int,
    val code: String,
    override val message: String,
    val requestId: String? = null,
    cause: Throwable? = null,
) : Exception(message, cause)

/** Non-HTTP transport failure (offline, timeout, DNS). */
class NetworkException(override val message: String, cause: Throwable? = null) : Exception(message, cause)

private val errorJson = Json { ignoreUnknownKeys = true }

/** Runs one Retrofit call and normalises failures into [ApiException] / [NetworkException]. */
suspend fun <T> apiCall(block: suspend () -> T): T {
    try {
        return block()
    } catch (http: HttpException) {
        throw http.toApiException()
    } catch (io: IOException) {
        throw NetworkException("网络连接失败，请检查网络后重试。", io)
    }
}

fun HttpException.toApiException(): ApiException {
    val status = code()
    val raw = runCatching { response()?.errorBody()?.string() }.getOrNull().orEmpty().trim()
    val parsed: JsonObject? = runCatching { errorJson.parseToJsonElement(raw) as? JsonObject }.getOrNull()

    val messageField = parsed?.get("message")
    val message = when {
        messageField is kotlinx.serialization.json.JsonArray ->
            messageField.mapNotNull { runCatching { it.jsonPrimitive.content }.getOrNull() }
                .joinToString("; ").ifBlank { null }
        messageField != null -> runCatching { messageField.jsonPrimitive.content }.getOrNull()?.takeIf { it.isNotBlank() }
        else -> null
    }

    val code = runCatching { parsed?.get("code")?.jsonPrimitive?.content }.getOrNull()?.takeIf { it.isNotBlank() }
        ?: "HTTP_$status"
    val requestId = runCatching { parsed?.get("requestId")?.jsonPrimitive?.content }.getOrNull()?.takeIf { it.isNotBlank() }

    val public = message
        ?: when (status) {
            401 -> "登录状态已失效，请重新登录。"
            403 -> "没有权限执行这个操作。"
            404 -> "内容不存在或已被删除。"
            in 500..599 -> "服务器开小差了，请稍后重试。"
            else -> "请求失败（$status）。"
        }

    return ApiException(status = status, code = code, message = public, requestId = requestId)
}

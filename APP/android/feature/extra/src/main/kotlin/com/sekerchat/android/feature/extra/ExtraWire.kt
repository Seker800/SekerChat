package com.sekerchat.android.feature.extra

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.ResponseBody
import org.json.JSONArray
import org.json.JSONObject

/**
 * Wire plumbing for the 群产物 / 任务清单 / 工作状态 / 活跃日历 screens.
 *
 * Responses arrive as [ResponseBody] rather than typed DTOs on purpose: `:feature:extra` does not
 * apply the kotlinx.serialization compiler plugin, so `@Serializable` classes declared here would
 * have no generated serializers (and the serialization runtime is only an `implementation`
 * dependency of `:core:model`, so it is not even on this module's compile classpath). Every call
 * still goes through `apiCall`, so failures surface as the usual `ApiException` / `NetworkException`.
 *
 * Reads are deliberately tolerant: absent, `null`, and newly-added fields never throw, because the
 * contract leaves several of these response bodies unspecified (see `APP/contracts/openapi.json`).
 */
private val EXTRA_JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()

/** Builds a JSON request body from a small DSL. */
internal fun jsonBody(build: JSONObject.() -> Unit): RequestBody =
    JSONObject().apply(build).toString().toRequestBody(EXTRA_JSON_MEDIA_TYPE)

internal fun ResponseBody.objectOrNull(): JSONObject? =
    runCatching { JSONObject(string()) }.getOrNull()

internal fun ResponseBody.arrayOrNull(): JSONArray? =
    runCatching { JSONArray(string()) }.getOrNull()

internal fun JSONObject.stringOrNull(key: String): String? =
    if (has(key) && !isNull(key)) runCatching { getString(key) }.getOrNull() else null

internal fun JSONObject.stringOrEmpty(key: String): String = stringOrNull(key).orEmpty()

internal fun JSONObject.longOrZero(key: String): Long =
    if (has(key) && !isNull(key)) runCatching { getLong(key) }.getOrDefault(0L) else 0L

internal fun JSONObject.intOrZero(key: String): Int =
    if (has(key) && !isNull(key)) runCatching { getInt(key) }.getOrDefault(0) else 0

internal fun JSONObject.booleanOrFalse(key: String): Boolean =
    if (has(key) && !isNull(key)) runCatching { getBoolean(key) }.getOrDefault(false) else false

internal fun JSONObject.objectOrNull(key: String): JSONObject? =
    if (has(key) && !isNull(key)) optJSONObject(key) else null

internal fun JSONObject.arrayOrNull(key: String): JSONArray? =
    if (has(key) && !isNull(key)) optJSONArray(key) else null

/** Reads `sourceMessageIds`, which the backend stores as a JSON array of strings. */
internal fun JSONObject.sourceMessageIds(): List<String> {
    val array = arrayOrNull("sourceMessageIds") ?: return emptyList()
    return array.stringItems()
}

internal fun JSONArray.stringItems(): List<String> = buildList {
    for (index in 0 until length()) {
        val value = optString(index, "")
        if (value.isNotBlank()) add(value)
    }
}

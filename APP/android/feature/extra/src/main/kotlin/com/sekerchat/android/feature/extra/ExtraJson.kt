package com.sekerchat.android.feature.extra

import com.sekerchat.android.core.network.apiCall
import okhttp3.ResponseBody
import org.json.JSONArray
import org.json.JSONObject

/**
 * JSON plumbing shared by the three screens in this module.
 *
 * The API contracts live in `APP/contracts/openapi.json`; these screens only read a handful of
 * fields from each payload, so the interfaces in this package return [ResponseBody] and the
 * projections below do the mapping with the platform JSON parser.
 *
 * That keeps the wire format owned by this file instead of by a generated serializer: the same
 * code compiles whether or not the module's build file applies the kotlinx.serialization plugin,
 * and every response still goes through [apiCall], so failures surface as the same
 * `ApiException` / `NetworkException` the rest of the app shows. The projections use defaults for
 * every optional field, mirroring the contract's `nullable`/optional entries.
 */
internal suspend fun requestJson(call: suspend () -> ResponseBody): JSONObject {
    val body = apiCall { call() }
    return body.use { response ->
        runCatching { JSONObject(response.string()) }
            .getOrElse { throw IllegalStateException("服务器返回了无法解析的数据。") }
    }
}

internal suspend fun requestJsonArray(call: suspend () -> ResponseBody): JSONArray {
    val body = apiCall { call() }
    return body.use { response ->
        runCatching { JSONArray(response.string()) }
            .getOrElse { throw IllegalStateException("服务器返回了无法解析的数据。") }
    }
}

/** Null-safe string: absent and explicit `null` both collapse to [fallback]. */
internal fun JSONObject.stringOr(key: String, fallback: String = ""): String =
    if (isNull(key)) fallback else optString(key, fallback)

/** Nullable string for contract fields the server is allowed to send as `null`. */
internal fun JSONObject.nullableString(key: String): String? =
    if (isNull(key)) null else optString(key, "").takeIf { it.isNotBlank() }

internal fun JSONObject.intOr(key: String, fallback: Int = 0): Int =
    if (isNull(key)) fallback else optInt(key, fallback)

internal fun JSONObject.longOr(key: String, fallback: Long = 0L): Long =
    if (isNull(key)) fallback else optLong(key, fallback)

internal fun JSONObject.boolOr(key: String, fallback: Boolean = false): Boolean =
    if (isNull(key)) fallback else optBoolean(key, fallback)

internal fun JSONObject.stringList(key: String): List<String> {
    val array = optJSONArray(key) ?: return emptyList()
    return (0 until array.length()).mapNotNull { index ->
        array.optString(index, "").takeIf { it.isNotBlank() }
    }
}

internal fun JSONObject.childObject(key: String): JSONObject? =
    if (isNull(key)) null else optJSONObject(key)

internal fun JSONObject.objectList(key: String): List<JSONObject> =
    optJSONArray(key)?.objectList().orEmpty()

internal fun JSONArray.objectList(): List<JSONObject> =
    (0 until length()).mapNotNull { index -> optJSONObject(index) }

/** ISO-8601 instant to a short local label, e.g. "2026年11月27日 14:30". */
internal fun formatDateTime(raw: String?): String {
    val instant = com.sekerchat.android.core.ui.parseIso(raw) ?: return ""
    return java.time.format.DateTimeFormatter.ofPattern("yyyy年M月d日 HH:mm")
        .format(instant.atZone(java.time.ZoneId.systemDefault()))
}

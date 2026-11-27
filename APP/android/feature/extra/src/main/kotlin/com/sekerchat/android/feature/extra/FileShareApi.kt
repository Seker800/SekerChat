package com.sekerchat.android.feature.extra

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.ResponseBody
import org.json.JSONObject
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Path

/**
 * Public share links for a channel file (`/api/groups/{groupId}/files/{fileId}/share*`).
 *
 * Paths are relative to the `/api/` base URL that `SekerChatClient.service()` configures.
 */
internal interface FileShareApi {

    /** Current managed share, or a generated draft (password + expiry, empty url) when none exists. */
    /** Revokes the link; the backend deletes the share row. */
    @DELETE("groups/{groupId}/files/{fileId}/share")
    suspend fun revoke(
        @Path("groupId") groupId: String,
        @Path("fileId") fileId: String,
    ): ResponseBody

    @GET("groups/{groupId}/files/{fileId}/share")
    suspend fun share(
        @Path("groupId") groupId: String,
        @Path("fileId") fileId: String,
    ): ResponseBody

    /**
     * Creates the link, or updates the existing one.
     *
     * The contract exposes `PATCH` here (not `POST`): the backend treats it as an upsert
     * (`upsertManagedShare`), which is exactly "create or save".
     */
    @PATCH("groups/{groupId}/files/{fileId}/share")
    suspend fun save(
        @Path("groupId") groupId: String,
        @Path("fileId") fileId: String,
        @Body body: RequestBody,
    ): ResponseBody

    /** Issues a new public token, invalidating every previously copied link. */
    @POST("groups/{groupId}/files/{fileId}/share/rotate")
    suspend fun rotate(
        @Path("groupId") groupId: String,
        @Path("fileId") fileId: String,
        @Body body: RequestBody,
    ): ResponseBody
}

data class ShareActivatedBy(
    val id: String,
    val email: String,
    val displayName: String?,
    val avatarUrl: String?,
) {
    val label: String get() = displayName?.takeIf { it.isNotBlank() } ?: email
}

/**
 * `getManagedShare` / `upsertManagedShare` / `rotateManagedShare` projection.
 *
 * The backend does not publish this response in `openapi.json` (the schema for the share routes is
 * an empty object), so the field list is taken from `serializeManagedShare` in
 * `APP/apps/backend/src/file-shares/file-shares.service.ts`.
 */
data class ManagedFileShare(
    val exists: Boolean,
    val id: String?,
    val fileId: String,
    val fileName: String,
    /** Decrypted by the server: the owner is supposed to forward it with the link. */
    val password: String,
    val url: String,
    val expiresAt: String,
    /** `DRAFT` | `ACTIVE` | `EXPIRED` | `REVOKED` | `CHANNEL_ARCHIVED`. */
    val status: String,
    val downloadCount: Int,
    val lastDownloadedAt: String?,
    val activatedBy: ShareActivatedBy?,
)

internal fun JSONObject.toManagedFileShare(): ManagedFileShare = ManagedFileShare(
    exists = boolOr("exists"),
    id = nullableString("id"),
    fileId = stringOr("fileId"),
    fileName = stringOr("fileName"),
    password = stringOr("password"),
    url = stringOr("url"),
    expiresAt = stringOr("expiresAt"),
    status = stringOr("status", "DRAFT"),
    downloadCount = intOr("downloadCount"),
    lastDownloadedAt = nullableString("lastDownloadedAt"),
    activatedBy = childObject("activatedBy")?.let { it.toShareActivatedBy() },
)

internal fun JSONObject.toShareActivatedBy(): ShareActivatedBy = ShareActivatedBy(
    id = stringOr("id"),
    email = stringOr("email"),
    displayName = nullableString("displayName"),
    avatarUrl = nullableString("avatarUrl"),
)

/**
 * Request bodies are written by hand to match the manual response mapping in this file. The
 * payloads are two flat strings, so a full mapper would add more surface than it removes.
 */
internal fun fileShareBody(password: String, expiresAt: String?): RequestBody {
    val payload = buildString {
        append("{\"password\":")
        append(quoteJson(password))
        if (expiresAt != null) {
            append(",\"expiresAt\":")
            append(quoteJson(expiresAt))
        }
        append('}')
    }
    return payload.toRequestBody(JSON_MEDIA_TYPE)
}

private val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()

private fun quoteJson(value: String): String = buildString {
    append('"')
    value.forEach { character ->
        when (character) {
            '"' -> append("\\\"")
            '\\' -> append("\\\\")
            '\n' -> append("\\n")
            '\r' -> append("\\r")
            '\t' -> append("\\t")
            else ->
                if (character < ' ') {
                    append("\\u")
                    append(character.code.toString(16).padStart(4, '0'))
                } else {
                    append(character)
                }
        }
    }
    append('"')
}

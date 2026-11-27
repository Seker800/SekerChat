package com.sekerchat.android.feature.extra

import okhttp3.ResponseBody
import org.json.JSONObject
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Query

/**
 * Album endpoints (`/api/album*`).
 *
 * Binary content is not proxied through these methods: thumbnails and full-size photos are loaded
 * by [com.sekerchat.android.core.ui.RemoteImage] from the `contentUrl` / `thumbnailUrl` the server
 * returns, so the authenticated image pipeline handles caching and downsampling once.
 */
internal interface AlbumApi {

    @GET("album/photos")
    suspend fun photos(
        @Query("cursor") cursor: String?,
        @Query("tag") tag: String?,
        @Query("limit") limit: Int?,
    ): ResponseBody

    @GET("album/tags")
    suspend fun tags(): ResponseBody

    /**
     * Records "the album has been seen up to the current revision".
     *
     * The endpoint takes no body and is album-wide: the contract has no per-photo seen flag,
     * unlike messages, so this is the closest honest mapping of "mark viewed".
     */
    @POST("album/viewed")
    suspend fun markViewed(): ResponseBody

    @GET("album/update-status")
    suspend fun updateStatus(): ResponseBody
}

data class AlbumPhoto(
    val id: String,
    /** `image` or `video`; the grid shows a play badge for videos. */
    val mediaType: String,
    val mimeType: String,
    val durationMs: Long?,
    val width: Int,
    val height: Int,
    val createdAt: String,
    val contentUrl: String,
    val thumbnailUrl: String?,
) {
    val isVideo: Boolean get() = mediaType == "video"
}

data class AlbumTag(
    val id: String,
    val name: String,
    val normalizedName: String,
    val photoCount: Int,
)

data class AlbumPage(
    val items: List<AlbumPhoto>,
    val nextCursor: String?,
)

data class AlbumUpdateStatus(
    val hasUpdates: Boolean,
    val revision: String?,
)

internal fun JSONObject.toAlbumPage(): AlbumPage = AlbumPage(
    items = objectList("items").map { it.toAlbumPhoto() },
    nextCursor = nullableString("nextCursor"),
)

internal fun JSONObject.toAlbumPhoto(): AlbumPhoto = AlbumPhoto(
    id = stringOr("id"),
    mediaType = stringOr("mediaType", "image"),
    mimeType = stringOr("mimeType"),
    durationMs = if (isNull("durationMs")) null else longOr("durationMs"),
    width = intOr("width"),
    height = intOr("height"),
    createdAt = stringOr("createdAt"),
    contentUrl = stringOr("contentUrl"),
    thumbnailUrl = nullableString("thumbnailUrl"),
)

internal fun JSONObject.toAlbumTag(): AlbumTag = AlbumTag(
    id = stringOr("id"),
    name = stringOr("name"),
    normalizedName = stringOr("normalizedName"),
    photoCount = intOr("photoCount"),
)

internal fun JSONObject.toAlbumUpdateStatus(): AlbumUpdateStatus = AlbumUpdateStatus(
    hasUpdates = boolOr("hasUpdates"),
    revision = nullableString("revision"),
)

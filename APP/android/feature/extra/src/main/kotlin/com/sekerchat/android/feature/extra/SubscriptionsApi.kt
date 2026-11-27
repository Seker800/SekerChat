package com.sekerchat.android.feature.extra

import okhttp3.ResponseBody
import org.json.JSONObject
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * Published articles (`/api/subscriptions*` in `APP/contracts/openapi.json`).
 *
 * Every method returns [ResponseBody]; see `ExtraJson.kt` for why the mapping is manual.
 * Paths are relative to the `/api/` base URL that `SekerChatClient.service()` configures.
 */
internal interface SubscriptionsApi {

    /** Published list for readers. `manage=true` would return drafts, which this screen never asks for. */
    @GET("subscriptions")
    suspend fun posts(@Query("cursor") cursor: String?): ResponseBody

    @GET("subscriptions/summary")
    suspend fun summary(): ResponseBody

    @GET("subscriptions/{postId}")
    suspend fun post(@Path("postId") postId: String): ResponseBody

    /**
     * Marks one article as read for the current user.
     *
     * The contract still exposes this route; the backend implements it by recording a view
     * (`PUT /subscriptions/{postId}/view` is the same operation under its newer name).
     */
    @POST("subscriptions/{postId}/read")
    suspend fun markRead(@Path("postId") postId: String): ResponseBody

    @POST("subscriptions/read/all")
    suspend fun markAllRead(): ResponseBody

    /** Streams an article attachment; used for downloadable files, never loaded into memory. */
    @GET("subscriptions/attachments/{attachmentId}/content")
    suspend fun attachmentContent(@Path("attachmentId") attachmentId: String): ResponseBody
}

// ---- projections of SubscriptionPostSummaryResponseDto / SubscriptionPostResponseDto ----

data class SubscriptionAuthor(
    val id: String,
    val displayName: String?,
    val email: String,
) {
    /** What the UI shows; the contract allows a member without a display name. */
    val label: String get() = displayName?.takeIf { it.isNotBlank() } ?: email.ifBlank { "未知作者" }
}

data class SubscriptionAttachment(
    val id: String,
    val originalName: String,
    val mimeType: String,
    val size: Long,
    val downloadCount: Int,
    /** `INLINE_IMAGE` or `DOWNLOADABLE_FILE`. */
    val usage: String,
) {
    val isInlineImage: Boolean get() = usage == "INLINE_IMAGE"
}

data class SubscriptionViewer(
    val userId: String,
    val displayName: String?,
    val email: String,
    val avatarUrl: String?,
    val firstViewedAt: String,
)

data class SubscriptionPostSummary(
    val id: String,
    val title: String,
    val bodyPreview: String,
    val tags: List<String>,
    val isPinned: Boolean,
    val viewCount: Int,
    val publishedAt: String?,
    val updatedAt: String,
    val author: SubscriptionAuthor?,
    val attachmentCount: Int,
    val hasAttachments: Boolean,
)

data class SubscriptionListPage(
    val items: List<SubscriptionPostSummary>,
    val nextCursor: String?,
    val unreadCount: Int,
    val pendingConfirmationCount: Int,
)

data class SubscriptionPostDetail(
    val id: String,
    val status: String,
    val title: String,
    val body: String,
    val tags: List<String>,
    val isPinned: Boolean,
    val viewCount: Int,
    val publishedAt: String?,
    val updatedAt: String,
    val author: SubscriptionAuthor?,
    val attachments: List<SubscriptionAttachment>,
    val viewers: List<SubscriptionViewer>,
)

/** `SubscriptionSummaryResponseDto`. */
data class SubscriptionReadSummary(
    val unreadCount: Int,
    val pendingConfirmationCount: Int,
)

internal fun JSONObject.toSubscriptionListPage(): SubscriptionListPage = SubscriptionListPage(
    items = objectList("items").map { it.toSubscriptionSummary() },
    nextCursor = nullableString("nextCursor"),
    unreadCount = intOr("unreadCount"),
    pendingConfirmationCount = intOr("pendingConfirmationCount"),
)

internal fun JSONObject.toSubscriptionSummary(): SubscriptionPostSummary = SubscriptionPostSummary(
    id = stringOr("id"),
    title = stringOr("title"),
    bodyPreview = stringOr("bodyPreview"),
    tags = stringList("tags"),
    isPinned = boolOr("isPinned"),
    viewCount = intOr("viewCount"),
    publishedAt = nullableString("publishedAt"),
    updatedAt = stringOr("updatedAt"),
    author = childObject("author")?.toSubscriptionAuthor(),
    attachmentCount = intOr("attachmentCount"),
    hasAttachments = boolOr("hasAttachments"),
)

internal fun JSONObject.toSubscriptionDetail(): SubscriptionPostDetail = SubscriptionPostDetail(
    id = stringOr("id"),
    status = stringOr("status"),
    title = stringOr("title"),
    body = stringOr("body"),
    tags = stringList("tags"),
    isPinned = boolOr("isPinned"),
    viewCount = intOr("viewCount"),
    publishedAt = nullableString("publishedAt"),
    updatedAt = stringOr("updatedAt"),
    author = childObject("author")?.toSubscriptionAuthor(),
    attachments = objectList("attachments").map { it.toSubscriptionAttachment() },
    viewers = objectList("viewers").map { it.toSubscriptionViewer() },
)

internal fun JSONObject.toSubscriptionAuthor(): SubscriptionAuthor = SubscriptionAuthor(
    id = stringOr("id"),
    displayName = nullableString("displayName"),
    email = stringOr("email"),
)

internal fun JSONObject.toSubscriptionAttachment(): SubscriptionAttachment = SubscriptionAttachment(
    id = stringOr("id"),
    originalName = stringOr("originalName"),
    mimeType = stringOr("mimeType"),
    size = longOr("size"),
    downloadCount = intOr("downloadCount"),
    usage = stringOr("usage"),
)

internal fun JSONObject.toSubscriptionViewer(): SubscriptionViewer = SubscriptionViewer(
    userId = stringOr("userId"),
    displayName = nullableString("displayName"),
    email = stringOr("email"),
    avatarUrl = nullableString("avatarUrl"),
    firstViewedAt = stringOr("firstViewedAt"),
)

internal fun JSONObject.toSubscriptionReadSummary(): SubscriptionReadSummary = SubscriptionReadSummary(
    unreadCount = intOr("unreadCount"),
    pendingConfirmationCount = intOr("pendingConfirmationCount"),
)

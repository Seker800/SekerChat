package com.sekerchat.android.core.network

import com.sekerchat.android.core.model.AppDevice
import com.sekerchat.android.core.model.AppDeviceRequest
import com.sekerchat.android.core.model.AppDeviceSession
import com.sekerchat.android.core.model.CheckInPanel
import com.sekerchat.android.core.model.CheckInToday
import com.sekerchat.android.core.model.CompleteUploadRequest
import com.sekerchat.android.core.model.CreateGroupRequest
import com.sekerchat.android.core.model.CreateMessageRequest
import com.sekerchat.android.core.model.CurrentUser
import com.sekerchat.android.core.model.DownloadUrl
import com.sekerchat.android.core.model.EditMessageRequest
import com.sekerchat.android.core.model.EmailRequest
import com.sekerchat.android.core.model.FinalizedChatAttachment
import com.sekerchat.android.core.model.Group
import com.sekerchat.android.core.model.InitiateUploadRequest
import com.sekerchat.android.core.model.InviteMemberRequest
import com.sekerchat.android.core.model.Message
import com.sekerchat.android.core.model.MessageList
import com.sekerchat.android.core.model.MonthlyReportList
import com.sekerchat.android.core.model.NotificationPreference
import com.sekerchat.android.core.model.ReadCursorRequest
import com.sekerchat.android.core.model.RealtimePull
import com.sekerchat.android.core.model.RealtimeTicket
import com.sekerchat.android.core.model.RefreshTokenRequest
import com.sekerchat.android.core.model.RequestCodeResponse
import com.sekerchat.android.core.model.Server
import com.sekerchat.android.core.model.TokenSession
import com.sekerchat.android.core.model.UpdateGroupRequest
import com.sekerchat.android.core.model.UserOption
import com.sekerchat.android.core.model.UpdateMemberRoleRequest
import com.sekerchat.android.core.model.UpdateNotificationsRequest
import com.sekerchat.android.core.model.AvatarUploadResponse
import com.sekerchat.android.core.model.PasswordLoginRequest
import com.sekerchat.android.core.model.CreateDmRequest
import com.sekerchat.android.core.model.DiscoverableGroup
import com.sekerchat.android.core.model.ChangePasswordRequest
import com.sekerchat.android.core.model.UpdateProfileRequest
import com.sekerchat.android.core.model.UploadPartResponse
import com.sekerchat.android.core.model.UploadSession
import com.sekerchat.android.core.model.UploadedParts
import com.sekerchat.android.core.model.VerifyCodeRequest
import kotlinx.serialization.json.JsonObject
import okhttp3.MultipartBody
import okhttp3.RequestBody
import retrofit2.http.Body
import retrofit2.http.Multipart
import retrofit2.http.Part
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * HTTP surface of the SekerChat backend.
 *
 * Paths mirror `contracts/openapi.json`; the bearer token is attached by [AuthInterceptor], so no
 * endpoint here carries an Authorization parameter.
 */
interface SekerChatApi {

    // ---- auth (token family only; the app never uses browser cookies) ----

    @POST("auth/token/request-code")
    suspend fun requestCode(@Body body: EmailRequest): RequestCodeResponse

    @POST("auth/token/login")
    suspend fun passwordLogin(@Body body: PasswordLoginRequest): TokenSession

    @POST("auth/token/verify-code")
    suspend fun verifyCode(@Body body: VerifyCodeRequest): TokenSession

    @POST("auth/token/refresh")
    suspend fun refresh(@Body body: RefreshTokenRequest): TokenSession

    @POST("auth/token/logout")
    suspend fun logout(@Body body: RefreshTokenRequest)

    // ---- app device credentials (the only backend addition for this client) ----

    @POST("auth/app/devices")
    suspend fun registerAppDevice(@Body body: AppDeviceRequest): AppDeviceSession

    @POST("auth/app/realtime-ticket")
    suspend fun realtimeTicket(
        @Header("x-app-device-token") deviceToken: String,
    ): RealtimeTicket

    @GET("auth/app/devices")
    suspend fun listAppDevices(): List<AppDevice>

    @DELETE("auth/app/devices/{deviceTokenId}")
    suspend fun revokeAppDevice(@Path("deviceTokenId") deviceTokenId: String)

    // ---- users ----

    @GET("users/dm-candidates")
    suspend fun dmCandidates(): List<UserOption>

    @POST("dm")
    suspend fun createDm(@Body body: CreateDmRequest): Group

    @GET("groups/admin/discovery")
    suspend fun discoverableGroups(): List<DiscoverableGroup>

    @POST("groups/{groupId}/admin/join")
    suspend fun joinGroup(@Path("groupId") groupId: String): Group

    @GET("users/me")
    suspend fun currentUser(): CurrentUser

    @PATCH("users/me")
    suspend fun updateProfile(@Body body: UpdateProfileRequest): CurrentUser

    @PATCH("auth/me/password")
    suspend fun changePassword(@Body body: ChangePasswordRequest)

    @Multipart
    @POST("avatars/users/me")
    suspend fun uploadUserAvatar(@Part file: MultipartBody.Part): AvatarUploadResponse

    // ---- servers & groups ----

    @GET("servers")
    suspend fun listServers(): List<Server>

    @GET("groups")
    suspend fun listGroups(@Query("view") view: String? = null): List<Group>

    /** Direct messages live outside the channel list, so they need their own call. */
    @GET("dm")
    suspend fun listDms(): List<Group>

    @GET("groups/{groupId}")
    suspend fun getGroup(@Path("groupId") groupId: String): Group

    @POST("groups")
    suspend fun createGroup(@Body body: CreateGroupRequest): Group

    @PATCH("groups/{groupId}")
    suspend fun updateGroup(@Path("groupId") groupId: String, @Body body: UpdateGroupRequest): Group

    @PATCH("groups/{groupId}/archive")
    suspend fun archiveGroup(
        @Path("groupId") groupId: String,
        @Body body: com.sekerchat.android.core.model.ArchiveGroupRequest,
    ): Group

    @PATCH("groups/{groupId}/notifications")
    suspend fun updateNotifications(
        @Path("groupId") groupId: String,
        @Body body: UpdateNotificationsRequest,
    ): NotificationPreference

    @POST("groups/{groupId}/members")
    suspend fun inviteMember(@Path("groupId") groupId: String, @Body body: InviteMemberRequest): Group

    @DELETE("groups/{groupId}/members/{userId}")
    suspend fun removeMember(
        @Path("groupId") groupId: String,
        @Path("userId") userId: String,
    ): Group

    @PATCH("groups/{groupId}/members/{userId}/role")
    suspend fun updateMemberRole(
        @Path("groupId") groupId: String,
        @Path("userId") userId: String,
        @Body body: UpdateMemberRoleRequest,
    ): Group

    @GET("groups/{groupId}/invite-candidates")
    suspend fun inviteCandidates(@Path("groupId") groupId: String): List<UserOption>

    @DELETE("groups/{groupId}/leave")
    suspend fun leaveGroup(@Path("groupId") groupId: String)

    @PATCH("groups/{groupId}/read-cursor")
    suspend fun advanceReadCursor(
        @Path("groupId") groupId: String,
        @Body body: ReadCursorRequest,
    ): JsonObject

    @POST("groups/{groupId}/mark-read")
    suspend fun markGroupRead(@Path("groupId") groupId: String): JsonObject

    // ---- messages ----

    @GET("groups/{groupId}/messages")
    suspend fun listMessages(
        @Path("groupId") groupId: String,
        @Query("cursor") cursor: String? = null,
        @Query("limit") limit: Int? = null,
    ): MessageList

    @POST("groups/{groupId}/messages")
    suspend fun createMessage(
        @Path("groupId") groupId: String,
        @Body body: CreateMessageRequest,
    ): Message

    @PATCH("groups/{groupId}/messages/{messageId}")
    suspend fun editMessage(
        @Path("groupId") groupId: String,
        @Path("messageId") messageId: String,
        @Body body: EditMessageRequest,
    ): Message

    @POST("groups/{groupId}/messages/{messageId}/revoke")
    suspend fun revokeMessage(
        @Path("groupId") groupId: String,
        @Path("messageId") messageId: String,
    ): Message

    // ---- files ----

    @Multipart
    @POST("avatars/servers/by-id/{serverId}")
    suspend fun uploadServerAvatar(
        @Path("serverId") serverId: String,
        @Part file: okhttp3.MultipartBody.Part,
    ): com.sekerchat.android.core.model.AvatarUploadResponse

    @GET("groups/{groupId}/files/{fileId}/download-url")
    suspend fun fileDownloadUrl(
        @Path("groupId") groupId: String,
        @Path("fileId") fileId: String,
    ): DownloadUrl

    @POST("uploads/initiate")
    suspend fun initiateUpload(@Body body: InitiateUploadRequest): UploadSession

    @GET("uploads/{sessionId}/parts")
    suspend fun uploadedParts(@Path("sessionId") sessionId: String): UploadedParts

    @PUT("uploads/{sessionId}/parts/{partNumber}")
    suspend fun uploadPart(
        @Path("sessionId") sessionId: String,
        @Path("partNumber") partNumber: Int,
        @Body body: RequestBody,
    ): UploadPartResponse

    @POST("uploads/{sessionId}/complete")
    suspend fun completeUpload(
        @Path("sessionId") sessionId: String,
        @Body body: CompleteUploadRequest,
    ): FinalizedChatAttachment

    @DELETE("uploads/{sessionId}")
    suspend fun abortUpload(@Path("sessionId") sessionId: String)

    // ---- attendance ----

    @GET("attendance/me/checkin/today")
    suspend fun checkInToday(): CheckInToday

    @POST("attendance/me/checkin")
    suspend fun checkIn(): CheckInToday

    @POST("attendance/me/checkout")
    suspend fun checkOut(): CheckInToday

    @GET("attendance/me/checkin/panel")
    suspend fun checkInPanel(@Query("month") month: String? = null): CheckInPanel

    @GET("attendance/me/monthly")
    suspend fun monthlyReports(): MonthlyReportList

    // ---- realtime pull fallback ----

    @GET("realtime/events")
    suspend fun pullRealtimeEvents(
        @Header("x-app-device-token") deviceToken: String,
        @Query("cursor") cursor: String? = null,
        @Query("limit") limit: Int? = null,
    ): RealtimePull
}

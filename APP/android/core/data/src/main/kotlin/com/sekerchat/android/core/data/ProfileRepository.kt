package com.sekerchat.android.core.data

import android.net.Uri
import com.sekerchat.android.core.model.CurrentUser
import com.sekerchat.android.core.model.UpdateProfileRequest
import com.sekerchat.android.core.network.SekerChatClient
import com.sekerchat.android.core.network.apiCall
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.toRequestBody

/** Profile edits, avatar uploads, DND and password changes. */
class ProfileRepository(
    private val client: SekerChatClient,
    private val session: SessionManager,
    private val files: FilesRepository,
) {
    suspend fun updateProfile(displayName: String?, dndUntil: String?): Result<CurrentUser> = runCatching {
        val user = apiCall { client.api().updateProfile(UpdateProfileRequest(displayName, dndUntil)) }
        session.updateUser(user)
        user
    }

    suspend fun uploadAvatar(uri: Uri): Result<String> = operationResult {
        val picked = files.describe(uri) ?: error("读不到这张图片，请换一张。")
        val bytes = files.readBytes(picked.uri) ?: error("读不到这张图片，请换一张。")
        val part = MultipartBody.Part.createFormData(
            "file",
            "avatar",
            bytes.toRequestBody((picked.mimeType.takeIf { it.startsWith("image/") } ?: "image/png").toMediaTypeOrNull()),
        )
        val uploaded = apiCall { client.api().uploadUserAvatar(part) }
        val avatarUrl = uploaded.avatarUrl ?: error("服务器没有返回新的头像地址。")
        val current = (session.state.value as? SessionState.LoggedIn)?.user
        if (current != null) session.updateUser(current.copy(avatarUrl = avatarUrl))
        avatarUrl
    }

    suspend fun changePassword(currentPassword: String, newPassword: String): Result<Unit> = runCatching {
        apiCall {
            client.api().changePassword(
                com.sekerchat.android.core.model.ChangePasswordRequest(currentPassword, newPassword),
            )
        }
    }
}

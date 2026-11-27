package com.sekerchat.android.feature.extra

import okhttp3.RequestBody
import okhttp3.ResponseBody
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Path

/**
 * One interface per screen area, all built on the app's single authenticated Retrofit stack via
 * `container.client.service(...)`. Paths are relative because the stack's base URL is `<origin>/api/`.
 *
 * Responses come back as raw [ResponseBody] on purpose: this module does not apply the
 * kotlin-serialization compiler plugin (see `feature/extra/build.gradle.kts`), so typed `@Serializable`
 * converters cannot be generated here. Bodies are decoded by the parsers in `ExtraModels.kt`
 * against the field names the backend actually returns for `contracts/openapi.json`.
 */
interface ExtraArtifactsApi {

    /** GET /api/groups/{groupId}/artifacts */
    @GET("groups/{groupId}/artifacts")
    suspend fun listArtifacts(@Path("groupId") groupId: String): ResponseBody

    /** GET /api/groups/{groupId}/artifacts/{artifactId} */
    @GET("groups/{groupId}/artifacts/{artifactId}")
    suspend fun getArtifact(
        @Path("groupId") groupId: String,
        @Path("artifactId") artifactId: String,
    ): ResponseBody

    /** POST /api/groups/{groupId}/artifacts/from-files/{fileId} — promote a sent attachment. */
    @POST("groups/{groupId}/artifacts/from-files/{fileId}")
    suspend fun addFromFile(
        @Path("groupId") groupId: String,
        @Path("fileId") fileId: String,
    ): ResponseBody
}

interface ExtraTasksApi {

    /** GET /api/groups/{groupId}/tasks */
    @GET("groups/{groupId}/tasks")
    suspend fun listTasks(@Path("groupId") groupId: String): ResponseBody

    /** POST /api/groups/{groupId}/tasks */
    @POST("groups/{groupId}/tasks")
    suspend fun createTask(
        @Path("groupId") groupId: String,
        @Body body: RequestBody,
    ): ResponseBody

    /** PATCH /api/groups/{groupId}/tasks/{taskId} */
    @PATCH("groups/{groupId}/tasks/{taskId}")
    suspend fun updateTask(
        @Path("groupId") groupId: String,
        @Path("taskId") taskId: String,
        @Body body: RequestBody,
    ): ResponseBody

    /** DELETE /api/groups/{groupId}/tasks/{taskId} */
    @DELETE("groups/{groupId}/tasks/{taskId}")
    suspend fun deleteTask(
        @Path("groupId") groupId: String,
        @Path("taskId") taskId: String,
    ): ResponseBody
}

interface ExtraWorkStateApi {

    /** GET /api/groups/{groupId}/work-state */
    @GET("groups/{groupId}/work-state")
    suspend fun getWorkState(@Path("groupId") groupId: String): ResponseBody

    /** PATCH /api/groups/{groupId}/work-state — the contract exposes PATCH, not PUT. */
    @PATCH("groups/{groupId}/work-state")
    suspend fun setWorkState(
        @Path("groupId") groupId: String,
        @Body body: RequestBody,
    ): ResponseBody

    /** GET /api/groups/{groupId}/work-state/history */
    @GET("groups/{groupId}/work-state/history")
    suspend fun getWorkStateHistory(@Path("groupId") groupId: String): ResponseBody

    /**
     * GET /api/system-config — the only source of the selectable status list (`workStatusDefs`,
     * a JSON-encoded array stored as a config string).
     */
    @GET("system-config")
    suspend fun getSystemConfig(): ResponseBody
}

interface ExtraActivityApi {

    /** GET /api/groups/{groupId}/messages/activity */
    @GET("groups/{groupId}/messages/activity")
    suspend fun getActivity(@Path("groupId") groupId: String): ResponseBody
}

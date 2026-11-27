package com.sekerchat.android.feature.extra

import org.json.JSONArray
import org.json.JSONObject

/**
 * Wire models for the four screens in this module.
 *
 * Field names follow the payloads the backend returns for `contracts/openapi.json`:
 * - artifacts reuse `FinalizedArtifactValueResponseDto` and add the list-only `fileExists` flag;
 * - tasks mirror `TasksService.taskSelect`;
 * - work state mirrors the `GroupWorkState` row plus the history rows in `OpsService`;
 * - activity mirrors `GroupMessageActivityResponseDto`.
 */
data class ExtraUserRef(
    val id: String = "",
    val displayName: String? = null,
    val email: String? = null,
) {
    /** Human label for the task/status lists: display name first, then email, then a neutral fallback. */
    val label: String
        get() = displayName?.takeIf { it.isNotBlank() }
            ?: email?.takeIf { it.isNotBlank() }
            ?: "未知用户"
}

data class ExtraArtifact(
    val id: String = "",
    val groupId: String = "",
    val uploaderId: String = "",
    val originalName: String = "未命名文件",
    val storedName: String = "",
    val relativePath: String = "",
    val mimeType: String = "application/octet-stream",
    val size: Long = 0L,
    val sourceFileId: String? = null,
    val createdAt: String? = null,
    val contentUrl: String = "",
    val metadataUrl: String? = null,
    /** `listArtifacts` probes object storage; the metadata route does not return the flag. */
    val fileExists: Boolean = true,
) {
    /** Whether the artifact started life as a message attachment (`from-files` promotion). */
    val fromMessageAttachment: Boolean get() = !sourceFileId.isNullOrBlank()

    companion object {
        fun fromJson(json: JSONObject): ExtraArtifact = ExtraArtifact(
            id = json.stringOrEmpty("id"),
            groupId = json.stringOrEmpty("groupId"),
            uploaderId = json.stringOrEmpty("uploaderId"),
            originalName = json.stringOrNull("originalName")?.takeIf { it.isNotBlank() } ?: "未命名文件",
            storedName = json.stringOrEmpty("storedName"),
            relativePath = json.stringOrEmpty("relativePath"),
            mimeType = json.stringOrNull("mimeType")?.takeIf { it.isNotBlank() }
                ?: "application/octet-stream",
            size = json.longOrZero("size"),
            sourceFileId = json.stringOrNull("sourceFileId"),
            createdAt = json.stringOrNull("createdAt"),
            contentUrl = json.stringOrEmpty("contentUrl"),
            metadataUrl = json.stringOrNull("metadataUrl"),
            fileExists = !json.has("fileExists") || json.booleanOrFalse("fileExists"),
        )
    }
}

fun parseArtifacts(body: JSONArray?): List<ExtraArtifact> {
    if (body == null) return emptyList()
    return buildList {
        for (index in 0 until body.length()) {
            val item = body.optJSONObject(index) ?: continue
            val artifact = ExtraArtifact.fromJson(item)
            if (artifact.id.isNotBlank()) add(artifact)
        }
    }
}

data class ExtraTask(
    val id: String = "",
    val groupId: String = "",
    val content: String = "",
    val completed: Boolean = false,
    val createdAt: String? = null,
    val completedAt: String? = null,
    val createdBy: ExtraUserRef? = null,
    val completedBy: ExtraUserRef? = null,
) {
    companion object {
        fun fromJson(json: JSONObject): ExtraTask = ExtraTask(
            id = json.stringOrEmpty("id"),
            groupId = json.stringOrEmpty("groupId"),
            content = json.stringOrEmpty("content"),
            completed = json.booleanOrFalse("completed"),
            createdAt = json.stringOrNull("createdAt"),
            completedAt = json.stringOrNull("completedAt"),
            createdBy = json.objectOrNull("createdBy")?.let(::parseUserRef),
            completedBy = json.objectOrNull("completedBy")?.let(::parseUserRef),
        )
    }
}

fun parseTasks(body: JSONArray?): List<ExtraTask> {
    if (body == null) return emptyList()
    return buildList {
        for (index in 0 until body.length()) {
            val item = body.optJSONObject(index) ?: continue
            val task = ExtraTask.fromJson(item)
            if (task.id.isNotBlank()) add(task)
        }
    }
}

fun parseUserRef(json: JSONObject): ExtraUserRef = ExtraUserRef(
    id = json.stringOrEmpty("id"),
    displayName = json.stringOrNull("displayName"),
    email = json.stringOrNull("email"),
)

data class ExtraWorkState(
    val status: String = "",
    val reason: String? = null,
    val sourceMessageIds: List<String> = emptyList(),
    val updatedByActorType: String? = null,
    val updatedByActorId: String? = null,
    val createdAt: String? = null,
    val updatedAt: String? = null,
) {
    companion object {
        fun fromJson(json: JSONObject): ExtraWorkState = ExtraWorkState(
            status = json.stringOrEmpty("status"),
            reason = json.stringOrNull("reason"),
            sourceMessageIds = json.sourceMessageIds(),
            updatedByActorType = json.stringOrNull("updatedByActorType"),
            updatedByActorId = json.stringOrNull("updatedByActorId"),
            createdAt = json.stringOrNull("createdAt"),
            updatedAt = json.stringOrNull("updatedAt"),
        )
    }
}

data class ExtraWorkStateRecord(
    val id: String = "",
    val fromStatus: String? = null,
    val toStatus: String = "",
    val reason: String? = null,
    val sourceMessageIds: List<String> = emptyList(),
    val actorType: String? = null,
    val actorId: String? = null,
    val createdAt: String? = null,
    val actor: ExtraUserRef? = null,
) {
    companion object {
        fun fromJson(json: JSONObject): ExtraWorkStateRecord = ExtraWorkStateRecord(
            id = json.stringOrEmpty("id"),
            fromStatus = json.stringOrNull("fromStatus"),
            toStatus = json.stringOrEmpty("toStatus"),
            reason = json.stringOrNull("reason"),
            sourceMessageIds = json.sourceMessageIds(),
            actorType = json.stringOrNull("actorType"),
            actorId = json.stringOrNull("actorId"),
            createdAt = json.stringOrNull("createdAt"),
            actor = json.objectOrNull("actor")?.let(::parseUserRef),
        )
    }
}

fun parseWorkStateHistory(body: JSONArray?): List<ExtraWorkStateRecord> {
    if (body == null) return emptyList()
    return buildList {
        for (index in 0 until body.length()) {
            val item = body.optJSONObject(index) ?: continue
            add(ExtraWorkStateRecord.fromJson(item))
        }
    }
}

/** One selectable status from `workStatusDefs`; `tone`/`textTone` are CSS hex colours. */
data class ExtraWorkStatusOption(
    val name: String = "",
    val tone: String? = null,
    val textTone: String? = null,
    val isArchive: Boolean = false,
    val isPackaging: Boolean = false,
) {
    companion object {
        fun fromJson(json: JSONObject): ExtraWorkStatusOption = ExtraWorkStatusOption(
            name = json.stringOrEmpty("name"),
            tone = json.stringOrNull("tone"),
            textTone = json.stringOrNull("textTone"),
            isArchive = json.booleanOrFalse("isArchive"),
            isPackaging = json.booleanOrFalse("isPackaging"),
        )
    }
}

/**
 * Reads the status list out of `GET /api/system-config`.
 *
 * The backend stores `workStatusDefs` as a JSON-encoded string, so both an encoded string and a
 * real array are accepted; an unknown/unset config simply yields an empty list and the screen
 * falls back to free-text entry.
 */
fun parseWorkStatusOptions(config: JSONObject?): List<ExtraWorkStatusOption> {
    if (config == null) return emptyList()
    val array = config.arrayOrNull("workStatusDefs")
        ?: config.stringOrNull("workStatusDefs")
            ?.takeIf { it.trim().startsWith("[") }
            ?.let { raw -> runCatching { JSONArray(raw) }.getOrNull() }
        ?: return emptyList()

    return buildList {
        for (index in 0 until array.length()) {
            val item = array.optJSONObject(index) ?: continue
            val option = ExtraWorkStatusOption.fromJson(item)
            if (option.name.isNotBlank()) add(option)
        }
    }
}

data class ExtraActivityDay(
    val date: String = "",
    val count: Int = 0,
)

fun parseActivityDays(body: JSONObject?): List<ExtraActivityDay> {
    val array = body?.arrayOrNull("days") ?: return emptyList()
    return buildList {
        for (index in 0 until array.length()) {
            val item = array.optJSONObject(index) ?: continue
            val date = item.stringOrEmpty("date")
            if (date.isBlank()) continue
            add(ExtraActivityDay(date = date, count = item.intOrZero("count")))
        }
    }
}

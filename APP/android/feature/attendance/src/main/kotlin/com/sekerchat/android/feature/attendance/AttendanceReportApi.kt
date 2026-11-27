package com.sekerchat.android.feature.attendance

import com.sekerchat.android.core.network.ApiException
import com.sekerchat.android.core.network.NetworkException
import com.sekerchat.android.core.network.apiCall
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.ResponseBody
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import retrofit2.http.GET
import retrofit2.http.Path
import retrofit2.http.Query
import java.time.LocalTime
import java.time.ZoneId

/**
 * 团队考勤与个人月报的接口层。
 *
 * 说明：`feature/attendance` 没有应用 kotlin-serialization 编译插件，也没有把
 * `kotlinx-serialization-json` 暴露到本模块的编译类路径（见 `feature/attendance/build.gradle.kts`），
 * 因此这里不能声明 `@Serializable` 的请求/响应类型。接口统一返回 [ResponseBody]，再按后端真实
 * 返回的字段解析：字段名以 `APP/contracts/openapi.json` 和 `apps/backend/src/attendance` 为准。
 *
 * 路径都相对于 `<origin>/api/`，由 [com.sekerchat.android.core.data.AppContainer.client] 的
 * Retrofit 栈提供 base URL 与鉴权。
 */
interface AttendanceReportApi {

    /** GET /api/attendance/daily —— 指定工作日的全员考勤投影（含未打卡成员）。 */
    @GET("attendance/daily")
    suspend fun dailySummaries(
        @Query("workDate") workDate: String,
        @Query("limit") limit: Int? = null,
        @Query("offset") offset: Int? = null,
    ): ResponseBody

    /** GET /api/attendance/users —— 可见成员目录。 */
    @GET("attendance/users")
    suspend fun members(): ResponseBody

    /** GET /api/attendance/users/stats —— 每个成员的周/月累计。 */
    @GET("attendance/users/stats")
    suspend fun memberStats(@Query("workDate") workDate: String? = null): ResponseBody

    /** GET /api/attendance/users/averages —— 每个成员的在线/打卡平均分钟数。 */
    @GET("attendance/users/averages")
    suspend fun memberAverages(): ResponseBody

    /** GET /api/attendance/me/monthly —— 已生成的个人月报列表。 */
    @GET("attendance/me/monthly")
    suspend fun monthlyReports(): ResponseBody

    /** GET /api/attendance/me/monthly/{month} —— 某个月的月报明细。 */
    @GET("attendance/me/monthly/{month}")
    suspend fun monthlyReport(@Path("month") month: String): ResponseBody

    /**
     * GET /api/system-config —— 读取考勤时间窗与工作日配置。
     *
     * 只用于判定“迟到”和“休息日”，接口本身在契约里存在，且对普通登录用户可见
     * （`SystemConfigService.getVisibleConfig` 默认包含 attendance* 字段）。
     */
    @GET("system-config")
    suspend fun systemConfig(): ResponseBody
}

/**
 * 一次最多取回的日考勤行数。
 *
 * 后端按“成员 × 日期”分页；团队视图一次只看一天，正常团队规模远小于该上限。
 */
private const val DAILY_PAGE_LIMIT = 200

// ---- 响应模型 ---------------------------------------------------------------------------

/** 考勤接口里嵌套的成员信息（`user: { id, email, displayName }`）。 */
data class AttendanceUserRef(
    val id: String = "",
    val displayName: String? = null,
    val email: String? = null,
) {
    val label: String
        get() = displayName?.takeIf { it.isNotBlank() }
            ?: email?.takeIf { it.isNotBlank() }
            ?: "未知成员"

    companion object {
        fun fromJson(json: JSONObject?): AttendanceUserRef {
            if (json == null) return AttendanceUserRef()
            return AttendanceUserRef(
                id = json.stringOrEmpty("id"),
                displayName = json.stringOrNull("displayName"),
                email = json.stringOrNull("email"),
            )
        }
    }
}

/** `GET /attendance/users` 返回的成员条目。 */
data class AttendanceMember(
    val id: String = "",
    val email: String = "",
    val displayName: String? = null,
    val role: String = "",
    val attendanceMode: String = "",
) {
    val label: String
        get() = displayName?.takeIf { it.isNotBlank() }
            ?: email.takeIf { it.isNotBlank() }
            ?: "未知成员"

    companion object {
        fun fromJson(json: JSONObject): AttendanceMember = AttendanceMember(
            id = json.stringOrEmpty("id"),
            email = json.stringOrEmpty("email"),
            displayName = json.stringOrNull("displayName"),
            role = json.stringOrEmpty("role"),
            attendanceMode = json.stringOrEmpty("attendanceMode"),
        )
    }
}

/** `GET /attendance/daily` 的一行。 */
data class AttendanceDailyRow(
    val id: String = "",
    val userId: String = "",
    val workDate: String = "",
    val clockInAt: String? = null,
    val clockOutAt: String? = null,
    val workedMinutes: Int? = null,
    val user: AttendanceUserRef = AttendanceUserRef(),
) {
    companion object {
        fun fromJson(json: JSONObject): AttendanceDailyRow {
            val user = AttendanceUserRef.fromJson(json.objectOrNull("user"))
            val userId = json.stringOrEmpty("userId").ifBlank { user.id }
            return AttendanceDailyRow(
                id = json.stringOrEmpty("id"),
                userId = userId,
                workDate = json.stringOrEmpty("workDate"),
                clockInAt = json.stringOrNull("clockInAt"),
                clockOutAt = json.stringOrNull("clockOutAt"),
                workedMinutes = json.intOrNull("workedMinutes"),
                user = user.copy(id = user.id.ifBlank { userId }),
            )
        }
    }
}

/** `GET /attendance/users/stats` 里的 stats 对象（只取界面用得到的字段）。 */
data class AttendanceMemberStats(
    val workDate: String = "",
    val weekWorkedMinutes: Int = 0,
    val monthWorkedMinutes: Int = 0,
    val weekStartDate: String = "",
    val weekEndDate: String = "",
    val monthStartDate: String = "",
    val monthEndDate: String = "",
) {
    companion object {
        fun fromJson(json: JSONObject?): AttendanceMemberStats {
            if (json == null) return AttendanceMemberStats()
            return AttendanceMemberStats(
                workDate = json.stringOrEmpty("workDate"),
                weekWorkedMinutes = json.intOrZero("weekWorkedMinutes"),
                monthWorkedMinutes = json.intOrZero("monthWorkedMinutes"),
                weekStartDate = json.stringOrEmpty("weekStartDate"),
                weekEndDate = json.stringOrEmpty("weekEndDate"),
                monthStartDate = json.stringOrEmpty("monthStartDate"),
                monthEndDate = json.stringOrEmpty("monthEndDate"),
            )
        }
    }
}

/** `GET /attendance/users/stats` 的一行。 */
data class AttendanceMemberStatsEntry(
    val user: AttendanceMember = AttendanceMember(),
    val stats: AttendanceMemberStats = AttendanceMemberStats(),
) {
    companion object {
        fun fromJson(json: JSONObject): AttendanceMemberStatsEntry = AttendanceMemberStatsEntry(
            user = AttendanceMember.fromJson(json.objectOrNull("user") ?: JSONObject()),
            stats = AttendanceMemberStats.fromJson(json.objectOrNull("stats")),
        )
    }
}

/** 在线/打卡的平均分钟数（`online` 或 `checkIn` 子对象）。 */
data class AttendanceAverageMinutes(
    val todayMinutes: Int = 0,
    val monthAverageMinutes: Double = 0.0,
    val totalAverageMinutes: Double = 0.0,
) {
    companion object {
        fun fromJson(json: JSONObject?): AttendanceAverageMinutes {
            if (json == null) return AttendanceAverageMinutes()
            return AttendanceAverageMinutes(
                todayMinutes = json.intOrZero("todayMinutes"),
                monthAverageMinutes = json.doubleOrZero("monthAverageMinutes"),
                totalAverageMinutes = json.doubleOrZero("totalAverageMinutes"),
            )
        }
    }
}

/** `GET /attendance/users/averages` 的一行。 */
data class AttendanceMemberAveragesEntry(
    val user: AttendanceMember = AttendanceMember(),
    val online: AttendanceAverageMinutes = AttendanceAverageMinutes(),
    val checkIn: AttendanceAverageMinutes = AttendanceAverageMinutes(),
) {
    companion object {
        fun fromJson(json: JSONObject): AttendanceMemberAveragesEntry = AttendanceMemberAveragesEntry(
            user = AttendanceMember.fromJson(json.objectOrNull("user") ?: JSONObject()),
            online = AttendanceAverageMinutes.fromJson(json.objectOrNull("online")),
            checkIn = AttendanceAverageMinutes.fromJson(json.objectOrNull("checkIn")),
        )
    }
}

/** 月报汇总；百分比在分母为 0 时后端返回 null。 */
data class AttendanceMonthlySummary(
    val expectedWorkDays: Int = 0,
    val targetMinutes: Int = 0,
    val onlineTotalMinutes: Int = 0,
    val checkInTotalMinutes: Int = 0,
    val onlineCompletionPercent: Int? = null,
    val checkInCompletionPercent: Int? = null,
    val overallCompletionPercent: Int? = null,
) {
    companion object {
        fun fromJson(json: JSONObject?): AttendanceMonthlySummary {
            if (json == null) return AttendanceMonthlySummary()
            return AttendanceMonthlySummary(
                expectedWorkDays = json.intOrZero("expectedWorkDays"),
                targetMinutes = json.intOrZero("targetMinutes"),
                onlineTotalMinutes = json.intOrZero("onlineTotalMinutes"),
                checkInTotalMinutes = json.intOrZero("checkInTotalMinutes"),
                onlineCompletionPercent = json.intOrNull("onlineCompletionPercent"),
                checkInCompletionPercent = json.intOrNull("checkInCompletionPercent"),
                overallCompletionPercent = json.intOrNull("overallCompletionPercent"),
            )
        }
    }
}

/** 月报的统计区间。 */
data class AttendanceMonthlyRange(
    val startDate: String = "",
    val endDate: String = "",
    val effectiveStartDate: String = "",
    val effectiveEndDate: String = "",
) {
    companion object {
        fun fromJson(json: JSONObject?): AttendanceMonthlyRange {
            if (json == null) return AttendanceMonthlyRange()
            return AttendanceMonthlyRange(
                startDate = json.stringOrEmpty("startDate"),
                endDate = json.stringOrEmpty("endDate"),
                effectiveStartDate = json.stringOrEmpty("effectiveStartDate"),
                effectiveEndDate = json.stringOrEmpty("effectiveEndDate"),
            )
        }
    }
}

/** 月报里的每日明细。 */
data class AttendanceMonthlyDay(
    val workDate: String = "",
    val status: String = "NOT_CHECKED_IN",
    val checkInAt: String? = null,
    val checkOutAt: String? = null,
    val checkInMinutes: Int = 0,
    val isWorkday: Boolean = false,
    val onlineMinutes: Int = 0,
) {
    companion object {
        fun fromJson(json: JSONObject): AttendanceMonthlyDay = AttendanceMonthlyDay(
            workDate = json.stringOrEmpty("workDate"),
            status = json.stringOrEmpty("status").ifBlank { "NOT_CHECKED_IN" },
            checkInAt = json.stringOrNull("checkInAt"),
            checkOutAt = json.stringOrNull("checkOutAt"),
            checkInMinutes = json.intOrZero("checkInMinutes"),
            isWorkday = json.booleanOrFalse("isWorkday"),
            onlineMinutes = json.intOrZero("onlineMinutes"),
        )
    }
}

/** `GET /attendance/me/monthly` 列表里的一项。 */
data class AttendanceMonthlyReport(
    val month: String = "",
    val generatedAt: String? = null,
    val dayCount: Int = 0,
    val summary: AttendanceMonthlySummary = AttendanceMonthlySummary(),
) {
    companion object {
        fun fromJson(json: JSONObject): AttendanceMonthlyReport = AttendanceMonthlyReport(
            month = json.stringOrEmpty("month"),
            generatedAt = json.stringOrNull("generatedAt"),
            dayCount = json.intOrZero("dayCount"),
            summary = AttendanceMonthlySummary.fromJson(json.objectOrNull("summary")),
        )
    }
}

/** `GET /attendance/me/monthly/{month}` 的完整响应。 */
data class AttendanceMonthlyReportDetail(
    val month: String = "",
    val displayName: String? = null,
    val generatedAt: String? = null,
    val timezone: String = "",
    val targetDailyMinutes: Int = 480,
    val range: AttendanceMonthlyRange = AttendanceMonthlyRange(),
    val summary: AttendanceMonthlySummary = AttendanceMonthlySummary(),
    val days: List<AttendanceMonthlyDay> = emptyList(),
) {
    val zone: ZoneId
        get() = runCatching { ZoneId.of(timezone) }.getOrElse { ZoneId.systemDefault() }

    companion object {
        fun fromJson(json: JSONObject): AttendanceMonthlyReportDetail = AttendanceMonthlyReportDetail(
            month = json.stringOrEmpty("month"),
            displayName = json.stringOrNull("displayName"),
            generatedAt = json.stringOrNull("generatedAt"),
            timezone = json.stringOrEmpty("timezone"),
            targetDailyMinutes = json.intOrZero("targetDailyMinutes").takeIf { it > 0 } ?: 480,
            range = AttendanceMonthlyRange.fromJson(json.objectOrNull("range")),
            summary = AttendanceMonthlySummary.fromJson(json.objectOrNull("summary")),
            days = json.arrayOrNull("days").objects().map { AttendanceMonthlyDay.fromJson(it) },
        )
    }
}

/**
 * 考勤配置；只在系统配置接口可用时填充，缺失时不做迟到/休息日判断。
 *
 * 默认值与后端 `getDefaultAttendanceConfig()` 一致（Asia/Shanghai、10:00 前签到、周一到周五），
 * 这样系统配置表还没写入这些 key 时，客户端判定和 `parseAttendanceConfig` 的结果仍然一致。
 */
data class AttendanceReportConfig(
    val timezone: String = "Asia/Shanghai",
    val clockInEnd: String = "10:00",
    val workDays: List<Int> = listOf(1, 2, 3, 4, 5),
) {
    val zone: ZoneId
        get() = runCatching { ZoneId.of(timezone) }.getOrElse { ZoneId.systemDefault() }

    val clockInEndTime: LocalTime?
        get() = runCatching { LocalTime.parse(clockInEnd) }.getOrNull()
}

// ---- 读取 -------------------------------------------------------------------------------

/** 读取某一天的全员考勤行。失败会抛出 [ApiException]/[NetworkException] 或解析异常。 */
internal suspend fun AttendanceReportApi.fetchDaily(dateKey: String): List<AttendanceDailyRow> =
    withContext(Dispatchers.IO) {
        readBody(apiCall { dailySummaries(workDate = dateKey, limit = DAILY_PAGE_LIMIT) }, ::decodeObject)
            .arrayOrNull("items")
            .objects()
            .map { AttendanceDailyRow.fromJson(it) }
    }

/** 读取可见成员目录。 */
internal suspend fun AttendanceReportApi.fetchMembers(): List<AttendanceMember> =
    withContext(Dispatchers.IO) {
        readBody(apiCall { members() }, ::decodeArray)
            .objects()
            .map { AttendanceMember.fromJson(it) }
            .filter { it.id.isNotBlank() }
    }

/** 读取成员周/月累计。 */
internal suspend fun AttendanceReportApi.fetchMemberStats(dateKey: String): List<AttendanceMemberStatsEntry> =
    withContext(Dispatchers.IO) {
        readBody(apiCall { memberStats(workDate = dateKey) }, ::decodeObject)
            .arrayOrNull("items")
            .objects()
            .map { AttendanceMemberStatsEntry.fromJson(it) }
    }

/** 读取成员平均分钟数。 */
internal suspend fun AttendanceReportApi.fetchMemberAverages(): List<AttendanceMemberAveragesEntry> =
    withContext(Dispatchers.IO) {
        readBody(apiCall { memberAverages() }, ::decodeObject)
            .arrayOrNull("items")
            .objects()
            .map { AttendanceMemberAveragesEntry.fromJson(it) }
    }

/** 读取已生成的个人月报列表（后端按月份倒序）。 */
internal suspend fun AttendanceReportApi.fetchMonthlyReports(): List<AttendanceMonthlyReport> =
    withContext(Dispatchers.IO) {
        readBody(apiCall { monthlyReports() }, ::decodeObject)
            .arrayOrNull("items")
            .objects()
            .map { AttendanceMonthlyReport.fromJson(it) }
            .filter { it.month.isNotBlank() }
    }

/** 读取某个月的个人月报。 */
internal suspend fun AttendanceReportApi.fetchMonthlyDetail(month: String): AttendanceMonthlyReportDetail =
    withContext(Dispatchers.IO) {
        readBody(apiCall { monthlyReport(month) }, ::decodeObject)
            .let { AttendanceMonthlyReportDetail.fromJson(it) }
    }

/** 读取考勤配置（时间窗与工作日）。 */
internal suspend fun AttendanceReportApi.fetchConfig(): AttendanceReportConfig =
    withContext(Dispatchers.IO) {
        val root = readBody(apiCall { systemConfig() }, ::decodeObject)
        val workDays = root.stringOrEmpty("attendanceWorkDays")
            .split(',')
            .mapNotNull { it.trim().toIntOrNull() }
            .filter { it in 0..6 }
        AttendanceReportConfig(
            // 空值/缺 key 时与后端 `parseAttendanceConfig` 的回退值保持一致。
            timezone = root.stringOrEmpty("attendanceTimezone").ifBlank { "Asia/Shanghai" },
            clockInEnd = root.stringOrEmpty("attendanceClockInEnd").ifBlank { "10:00" },
            workDays = workDays.ifEmpty { listOf(1, 2, 3, 4, 5) },
        )
    }

// ---- JSON 工具 --------------------------------------------------------------------------

private fun <T> readBody(body: ResponseBody, parse: (String) -> T): T = try {
    parse(body.string())
} catch (error: JSONException) {
    throw ApiException(
        status = 200,
        code = "INVALID_RESPONSE",
        message = "服务器返回的数据格式不正确。",
        cause = error,
    )
} catch (error: java.io.IOException) {
    throw NetworkException("网络连接失败，请检查网络后重试。", error)
} catch (error: Exception) {
    throw ApiException(
        status = 200,
        code = "INVALID_RESPONSE",
        message = "服务器返回的数据格式不正确。",
        cause = error,
    )
}

private fun decodeObject(raw: String): JSONObject = JSONObject(raw)

private fun decodeArray(raw: String): JSONArray = JSONArray(raw)

/** JSON 数组转对象列表；忽略 null 元素，兼容后端省略数组的响应。 */
private fun JSONArray?.objects(): List<JSONObject> {
    if (this == null) return emptyList()
    return buildList {
        for (index in 0 until length()) {
            optJSONObject(index)?.let(::add)
        }
    }
}

private fun JSONObject.stringOrNull(key: String): String? =
    if (has(key) && !isNull(key)) runCatching { getString(key) }.getOrNull() else null

private fun JSONObject.stringOrEmpty(key: String): String = stringOrNull(key).orEmpty()

private fun JSONObject.intOrZero(key: String): Int = intOrNull(key) ?: 0

private fun JSONObject.intOrNull(key: String): Int? =
    if (has(key) && !isNull(key)) runCatching { getDouble(key).toInt() }.getOrNull() else null

private fun JSONObject.doubleOrZero(key: String): Double =
    if (has(key) && !isNull(key)) runCatching { getDouble(key) }.getOrDefault(0.0) else 0.0

private fun JSONObject.booleanOrFalse(key: String): Boolean =
    if (has(key) && !isNull(key)) runCatching { getBoolean(key) }.getOrDefault(false) else false

private fun JSONObject.objectOrNull(key: String): JSONObject? =
    if (has(key) && !isNull(key)) optJSONObject(key) else null

private fun JSONObject.arrayOrNull(key: String): JSONArray? =
    if (has(key) && !isNull(key)) optJSONArray(key) else null

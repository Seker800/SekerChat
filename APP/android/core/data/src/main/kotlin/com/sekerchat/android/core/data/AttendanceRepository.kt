package com.sekerchat.android.core.data

import com.sekerchat.android.core.model.CheckInPanel
import com.sekerchat.android.core.model.CheckInToday
import com.sekerchat.android.core.model.MonthlyReportList
import com.sekerchat.android.core.network.SekerChatClient
import com.sekerchat.android.core.network.apiCall

/** Attendance verbs; reads fall back to the last snapshot when the device is offline. */
class AttendanceRepository(
    private val client: SekerChatClient,
    private val cache: RemoteCache,
) {

    /** Read through the shared snapshot cache so the board still renders offline. */
    suspend fun today(): CheckInToday = withCache("attendance:today", CheckInToday.serializer()) {
        apiCall { client.api().checkInToday() }
    }

    suspend fun checkIn(): CheckInToday = apiCall { client.api().checkIn() }

    suspend fun checkOut(): CheckInToday = apiCall { client.api().checkOut() }

    suspend fun panel(): CheckInPanel = withCache("attendance:panel", CheckInPanel.serializer()) {
        apiCall { client.api().checkInPanel() }
    }

    suspend fun monthlyReports(): MonthlyReportList =
        withCache("attendance:monthly", MonthlyReportList.serializer()) {
            apiCall { client.api().monthlyReports() }
        }

    private suspend fun <T> withCache(
        key: String,
        serializer: kotlinx.serialization.KSerializer<T>,
        fetch: suspend () -> T,
    ): T = cache.load(key, serializer, fetch).value
}

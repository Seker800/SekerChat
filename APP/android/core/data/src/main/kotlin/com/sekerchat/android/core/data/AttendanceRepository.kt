package com.sekerchat.android.core.data

import com.sekerchat.android.core.model.CheckInPanel
import com.sekerchat.android.core.model.CheckInToday
import com.sekerchat.android.core.model.MonthlyReportList
import com.sekerchat.android.core.network.SekerChatClient
import com.sekerchat.android.core.network.apiCall

/** Attendance verbs; every call is online-only because the server owns the projection. */
class AttendanceRepository(private val client: SekerChatClient) {

    suspend fun today(): CheckInToday = apiCall { client.api().checkInToday() }

    suspend fun checkIn(): CheckInToday = apiCall { client.api().checkIn() }

    suspend fun checkOut(): CheckInToday = apiCall { client.api().checkOut() }

    suspend fun panel(): CheckInPanel = apiCall { client.api().checkInPanel() }

    suspend fun monthlyReports(): MonthlyReportList = apiCall { client.api().monthlyReports() }
}

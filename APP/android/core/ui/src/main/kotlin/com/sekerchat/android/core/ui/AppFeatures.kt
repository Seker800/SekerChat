package com.sekerchat.android.core.ui

/**
 * Switches for surfaces that exist but are not offered yet.
 *
 * Kept as constants (not remote config) so a disabled feature also drops its navigation route
 * instead of leaving an unreachable screen behind.
 */
object AppFeatures {
    /** 文章订阅 / 相册: built, but hidden until the experience is worth shipping. */
    const val CONTENT_SURFACES = false

    /** 团队考勤报表与月报: hidden for now, the personal board is what people use. */
    const val ATTENDANCE_REPORT = false
}

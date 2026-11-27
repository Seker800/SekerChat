package com.sekerchat.android.core.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter

private val timeFormatter = DateTimeFormatter.ofPattern("HH:mm")
private val dayFormatter = DateTimeFormatter.ofPattern("M月d日")
private val dayWithYearFormatter = DateTimeFormatter.ofPattern("yyyy年M月d日")

fun Instant.toLocal(): ZonedDateTime = atZone(ZoneId.systemDefault())

fun parseIso(value: String?): Instant? = runCatching { Instant.parse(value) }.getOrNull()

/** Chat-style timestamp: time today, day label earlier, year when it is another year. */
fun formatMessageTime(raw: String?): String {
    val instant = parseIso(raw) ?: return ""
    val zoned = instant.toLocal()
    val today = LocalDate.now()
    return when {
        zoned.toLocalDate() == today -> timeFormatter.format(zoned)
        zoned.toLocalDate() == today.minusDays(1) -> "昨天 ${timeFormatter.format(zoned)}"
        zoned.year == today.year -> "${dayFormatter.format(zoned)} ${timeFormatter.format(zoned)}"
        else -> "${dayWithYearFormatter.format(zoned)} ${timeFormatter.format(zoned)}"
    }
}

fun formatDayLabel(raw: String?): String {
    val instant = parseIso(raw) ?: return ""
    val zoned = instant.toLocal()
    val today = LocalDate.now()
    val date = zoned.toLocalDate()
    return when {
        date == today -> "今天"
        date == today.minusDays(1) -> "昨天"
        date.year == today.year -> dayFormatter.format(date)
        else -> dayWithYearFormatter.format(date)
    }
}

/** Day bucket key used to decide where a date separator belongs. */
fun dayKey(raw: String?): String? = parseIso(raw)?.toLocal()?.toLocalDate()?.toString()

fun formatMinutes(minutes: Int): String {
    if (minutes <= 0) return "0 分钟"
    val hours = minutes / 60
    val rest = minutes % 60
    return when {
        hours == 0 -> "$rest 分钟"
        rest == 0 -> "$hours 小时"
        else -> "$hours 小时 $rest 分钟"
    }
}

private val mentionRegex = Regex("@[\\p{L}\\p{N}_\\-]+")
private val urlRegex = Regex("https?://\\S+")
private val codeRegex = Regex("`([^`]+)`")

/** Lightweight markdown: `code`, @mentions and links get colour; everything else stays plain. */
@Composable
fun messageText(text: String): AnnotatedString {
    val mentionColor = MaterialTheme.colorScheme.primary
    val linkColor = MaterialTheme.colorScheme.tertiary
    return buildAnnotatedString {
        var cursor = 0
        val matches = buildList {
            mentionRegex.findAll(text).forEach { add(it.range to SpanStyle(color = mentionColor, fontWeight = FontWeight.Medium)) }
            urlRegex.findAll(text).forEach { add(it.range to SpanStyle(color = linkColor)) }
            codeRegex.findAll(text).forEach {
                add(
                    it.groups[1]!!.range to SpanStyle(
                        fontFamily = FontFamily.Monospace,
                        background = Color(0x22808080),
                    ),
                )
            }
        }.sortedBy { it.first.first }

        for ((range, style) in matches) {
            if (range.first < cursor) continue
            append(text.substring(cursor, range.first))
            withStyle(style) { append(text.substring(range.first, range.last + 1)) }
            cursor = range.last + 1
        }
        append(text.substring(cursor))
    }
}

fun formatFileSize(bytes: Long): String = when {
    bytes < 1024 -> "$bytes B"
    bytes < 1024 * 1024 -> "${bytes / 1024} KB"
    bytes < 1024L * 1024 * 1024 -> String.format("%.1f MB", bytes / 1024.0 / 1024.0)
    else -> String.format("%.1f GB", bytes / 1024.0 / 1024.0 / 1024.0)
}

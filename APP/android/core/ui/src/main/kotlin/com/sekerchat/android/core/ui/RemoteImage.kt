package com.sekerchat.android.core.ui

import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * How the app fetches bytes for images.
 *
 * Bound once at startup to the authenticated HTTP client, so private attachments and avatars load
 * without putting a token into an image URL.
 */
fun interface ByteFetcher {
    suspend fun fetch(url: String): ByteArray?
}

object ImageFetch {
    @Volatile
    var fetcher: ByteFetcher? = null
}

private object BitmapCache {
    private const val MAX_ENTRIES = 96

    private val cache = object : LinkedHashMap<String, ImageBitmap>(MAX_ENTRIES, 0.75f, true) {
        override fun removeEldestEntry(
            eldest: MutableMap.MutableEntry<String, ImageBitmap>?,
        ): Boolean = size > MAX_ENTRIES
    }

    fun get(key: String): ImageBitmap? = synchronized(cache) { cache[key] }

    fun put(key: String, value: ImageBitmap) {
        synchronized(cache) { cache[key] = value }
    }
}

/** Loads a remote image through [ImageFetch] with a small in-memory cache. */
@Composable
fun RemoteImage(
    url: String?,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    contentScale: ContentScale = ContentScale.Crop,
) {
    var image by remember(url) { mutableStateOf(url?.let(BitmapCache::get)) }
    var failed by remember(url) { mutableStateOf(false) }

    LaunchedEffect(url) {
        if (url.isNullOrBlank() || image != null) return@LaunchedEffect
        val bytes = ImageFetch.fetcher?.fetch(url)
        if (bytes == null) {
            android.util.Log.w("RemoteImage", "no bytes for $url")
            failed = true
            return@LaunchedEffect
        }
        val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
        if (decoded == null) {
            android.util.Log.w("RemoteImage", "decode failed (${bytes.size} bytes) for $url")
            failed = true
        } else {
            BitmapCache.put(url, decoded)
            image = decoded
        }
    }

    val current = image
    val placeholder = MaterialTheme.colorScheme.surfaceVariant
    if (current != null) {
        Image(
            bitmap = current,
            contentDescription = contentDescription,
            modifier = modifier,
            contentScale = contentScale,
        )
    } else {
        Box(modifier = modifier.background(placeholder)) {
            if (failed) {
                Text(
                    text = "无法显示",
                    color = Color.White,
                    style = androidx.compose.material3.MaterialTheme.typography.labelSmall,
                    modifier = Modifier.align(Alignment.Center),
                )
            }
        }
    }
}

/** Circular avatar with an initial fallback, matching the web client's visual language. */
@Composable
fun Avatar(
    url: String?,
    name: String?,
    modifier: Modifier = Modifier,
    size: Dp = 40.dp,
    shape: Shape = CircleShape,
) {
    if (!url.isNullOrBlank()) {
        RemoteImage(
            url = url,
            contentDescription = name,
            modifier = modifier.clip(shape).size(size),
        )
        return
    }

    Box(
        modifier = modifier
            .clip(shape)
            .background(MaterialTheme.colorScheme.primaryContainer)
            .size(size),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = initialOf(name),
            color = MaterialTheme.colorScheme.onPrimaryContainer,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

private fun initialOf(name: String?): String {
    val trimmed = name?.trim().orEmpty()
    return if (trimmed.isEmpty()) "?" else trimmed.take(1).uppercase()
}

package com.sekerchat.android.core.ui

import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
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
import androidx.compose.ui.text.style.TextAlign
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

/**
 * Decoded-bitmap cache bounded by bytes rather than entries: a few thumbnails and avatars must
 * not be able to hold tens of megabytes of full-size bitmaps.
 */
private object BitmapCache {
    private const val MAX_BYTES = 24L * 1024 * 1024

    private val cache = object : LinkedHashMap<String, ImageBitmap>(0, 0.75f, true) {}
    private var totalBytes = 0L

    fun get(key: String): ImageBitmap? = synchronized(cache) { cache[key] }

    fun put(key: String, value: ImageBitmap) {
        synchronized(cache) {
            cache[key]?.let { totalBytes -= it.estimatedBytes() }
            cache[key] = value
            totalBytes += value.estimatedBytes()
            val iterator = cache.entries.iterator()
            while (totalBytes > MAX_BYTES && iterator.hasNext()) {
                val entry = iterator.next()
                totalBytes -= entry.value.estimatedBytes()
                iterator.remove()
            }
        }
    }

    private fun ImageBitmap.estimatedBytes(): Long = width.toLong() * height.toLong() * 4L
}

/**
 * Decodes at roughly [targetPx] on the long edge.
 *
 * Without this a 12MP photo is fully decoded for a 220dp bubble — ~48MB of heap per image.
 */
private fun decodeSampled(bytes: ByteArray, targetPx: Int): ImageBitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    val longest = maxOf(bounds.outWidth, bounds.outHeight)
    if (longest <= 0) return null

    var sample = 1
    while (longest / (sample * 2) >= targetPx) sample *= 2

    val options = BitmapFactory.Options().apply { inSampleSize = sample }
    return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)?.asImageBitmap()
}

/** Loads a remote image through [ImageFetch] with a small in-memory cache. */
@Composable
fun RemoteImage(
    url: String?,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    contentScale: ContentScale = ContentScale.Crop,
    /** Shown inside the frame when loading fails; avatars pass null and fall back to their initial. */
    failureHint: String? = null,
    /** Long-edge target in pixels: avatars stay tiny, thumbnails moderate, the viewer large. */
    targetPx: Int = 512,
) {
    val cacheKey = "$url@$targetPx"
    var image by remember(cacheKey) { mutableStateOf(url?.let { BitmapCache.get(cacheKey) }) }
    var failed by remember(cacheKey) { mutableStateOf(false) }

    LaunchedEffect(cacheKey) {
        if (url.isNullOrBlank() || image != null) return@LaunchedEffect
        val bytes = ImageFetch.fetcher?.fetch(url)
        if (bytes == null) {
            android.util.Log.w("RemoteImage", "no bytes for $url")
            failed = true
            return@LaunchedEffect
        }
        // Decoding is CPU-bound: doing it on the composition thread drops frames during transitions.
        val decoded = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Default) {
            decodeSampled(bytes, targetPx)
        }
        if (decoded == null) {
            android.util.Log.w("RemoteImage", "decode failed (${bytes.size} bytes) for $url")
            failed = true
        } else {
            BitmapCache.put(cacheKey, decoded)
            image = decoded
        }
    }

    val current = image
    if (current != null) {
        Image(
            bitmap = current,
            contentDescription = contentDescription,
            modifier = modifier,
            contentScale = contentScale,
        )
        return
    }

    // No image yet (or it failed): stay transparent so the caller's fallback shows through.
    Box(modifier = modifier) {
        if (failed && failureHint != null) {
            Text(
                text = failureHint,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                style = MaterialTheme.typography.labelSmall,
                textAlign = TextAlign.Center,
                modifier = Modifier.align(Alignment.Center).padding(4.dp),
            )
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
    // The initial is always painted first: a missing or failed avatar degrades to it instead of
    // an error smudge inside a 46dp square.
    Box(
        modifier = modifier
            .clip(shape)
            // Neutral placeholder, the way a messenger renders missing avatars.
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .size(size),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = initialOf(name),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            fontWeight = FontWeight.Medium,
        )
        if (!url.isNullOrBlank()) {
            RemoteImage(
                url = url,
                contentDescription = name,
                modifier = Modifier.matchParentSize(),
                targetPx = 160,
            )
        }
    }
}

private fun initialOf(name: String?): String {
    val trimmed = name?.trim().orEmpty()
    return if (trimmed.isEmpty()) "?" else trimmed.take(1).uppercase()
}

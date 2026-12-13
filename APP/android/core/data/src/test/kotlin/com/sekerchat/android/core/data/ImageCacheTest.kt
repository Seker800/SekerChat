package com.sekerchat.android.core.data

import kotlinx.coroutines.*
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import java.io.ByteArrayInputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.nio.file.Files
import org.junit.Assert.*
import org.junit.Test

class ImageCacheTest {
    @Test fun boundsUnknownLengthStreamsWithoutReadingTheRemainder() {
        val bytes = ByteArray(100_000)
        val stream = ByteArrayInputStream(bytes)
        assertNull(stream.readBounded(8192))
        assertEquals(bytes.size - 8193, stream.available())
        assertArrayEquals(bytes, bytes.inputStream().readBounded(bytes.size.toLong()))
    }

    @Test fun enforcesBudgetDuringTheSession() {
        val root = Files.createTempDirectory("media-test").toFile()
        try {
            val cache = ImageDiskCache(root, maxBytes = 10)
            val content = byteArrayOf(1, 2, 3, 4, 5, 6)
            cache.write("photo", content)
            assertArrayEquals(content, cache.read("photo"))
            val directory = root.resolve("image-cache")
            directory.listFiles()!!.single().setLastModified(System.currentTimeMillis() - 60_000)
            cache.write("new", content)
            assertNull(cache.read("photo"))
            assertArrayEquals(content, cache.read("new"))
            cache.clear()
            assertNull(cache.read("new"))
        } finally {
            root.deleteRecursively()
        }
    }

    @Test fun sharesRequestsWithinOneAccountEvenIfOneReaderLeaves() = runBlocking {
        val root = Files.createTempDirectory("image-session").toFile()
        val count = AtomicInteger()
        val started = CountDownLatch(1)
        val release = CountDownLatch(1)
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val n = count.incrementAndGet()
            if (n == 1) {
                started.countDown()
                release.await(5, TimeUnit.SECONDS)
            }
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
                .code(200).message("OK").body(byteArrayOf(n.toByte()).toResponseBody()).build()
        }.build()
        val cache = ImageDiskCache(root)
        val url = "https://example.org/photo".toHttpUrl()
        fun session(id: String) = SessionImages(cache, id, client::newCall)
        val first = session("one")
        val second = session("two")
        try {
            val readers = List(8) { async(start = CoroutineStart.UNDISPATCHED) { first.fetch(url) } }
            assertTrue(started.await(5, TimeUnit.SECONDS))
            readers.first().cancel()
            release.countDown()
            readers.drop(1).forEach { assertArrayEquals(byteArrayOf(1), it.await()) }
            assertArrayEquals(byteArrayOf(1), first.fetch(url))
            assertArrayEquals(byteArrayOf(2), second.fetch(url))
            assertEquals(2, count.get())
        } finally {
            release.countDown()
            first.close()
            second.close()
            root.deleteRecursively()
        }
    }
}

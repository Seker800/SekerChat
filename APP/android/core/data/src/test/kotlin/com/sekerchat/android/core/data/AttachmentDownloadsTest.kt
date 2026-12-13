package com.sekerchat.android.core.data

import java.io.IOException
import java.nio.file.Files
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.*
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.*
import org.junit.Test

class AttachmentDownloadsTest {
    @Test fun isolatesSameNameAndLengthAndPublishesOnlyCompleteDownloads() = runBlocking {
        val root = Files.createTempDirectory("downloads").toFile()
        val requests = AtomicInteger()
        val started = CountDownLatch(1)
        val release = CountDownLatch(1)
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            requests.incrementAndGet()
            val path = chain.request().url.encodedPath
            if (path == "/late") {
                started.countDown()
                release.await(5, TimeUnit.SECONDS)
            }
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
                .code(200).message("OK").body(path.toResponseBody()).build()
        }.build()
        val downloads = AttachmentDownloads(root, client)
        suspend fun fetch(id: String, account: String = "one", size: Long = 2) =
            downloads.fetch(account, "https://example.org/$id", "report.txt", size)
        try {
            val a = fetch("a")
            assertEquals(a, fetch("a"))
            assertEquals(1, requests.get())
            assertEquals("/b", fetch("b").readText())
            assertEquals("/a", a.readText())
            assertNotEquals(a, fetch("a", "two"))
            assertTrue(runCatching { fetch("c", size = 3) }.exceptionOrNull() is IOException)
            assertTrue(runCatching { fetch("d", size = 1) }.exceptionOrNull() is IOException)
            assertEquals(3, root.walk().count { it.isFile })
            val late = async(Dispatchers.IO) { runCatching { fetch("late", size = 5) } }
            assertTrue(started.await(5, TimeUnit.SECONDS))
            downloads.clear()
            release.countDown()
            assertTrue(late.await().isFailure)
            assertFalse(root.walk().any { it.isFile })
        } finally {
            release.countDown()
            downloads.clear()
        }
    }
}

package com.sekerchat.android.core.network

import com.sun.net.httpserver.HttpServer
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Request
import org.junit.Assert.*
import org.junit.Test
import java.net.InetSocketAddress
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class SessionBoundaryTest {
    @Test fun originIncludesTransportHostAndEffectivePort() {
        val address = ServerAddress("https://chat.example")
        assertTrue(address.owns("https://CHAT.example:443/api/photo".toHttpUrl()))
        for (url in listOf("http://chat.example", "https://chat.example:8443",
            "https://chat.example.invalid", "https://user@chat.example")) {
            assertFalse(address.owns(url.toHttpUrl()))
        }
    }

    @Test fun delayedRefreshCannotRestoreCredentialsAfterAccountSwitch() {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        val started = CountDownLatch(1)
        val resume = CountDownLatch(1)
        val origin = "http://127.0.0.1:${server.address.port}"
        val store = InMemorySessionStore("first", "secret")
        val client = SekerChatClient(ServerAddress(origin), store)
        server.createContext("/api/auth/token/refresh") { exchange ->
            exchange.requestBody.use { it.readBytes() }
            started.countDown()
            resume.await(5, TimeUnit.SECONDS)
            val data = """{"user":{"id":"old","email":"a@example.org"},"accessToken":"rotated","refreshToken":"next"}""".toByteArray()
            exchange.sendResponseHeaders(200, data.size.toLong())
            exchange.responseBody.use { it.write(data) }
        }
        server.createContext("/check") { exchange ->
            val auth = exchange.requestHeaders.getFirst("Authorization")
            exchange.sendResponseHeaders(if (auth == "Bearer first") 401 else 204, -1)
            exchange.close()
        }
        server.start()
        try {
            fun checkStatus() = client.rawClient.newCall(Request.Builder().url("$origin/check").build())
                .execute().use { it.code }
            val pending = CompletableFuture.supplyAsync { checkStatus() }
            assertTrue(started.await(5, TimeUnit.SECONDS))
            store.clear()
            store.saveTokens("second", "second-refresh")
            resume.countDown()
            assertEquals(401, pending.get(5, TimeUnit.SECONDS))
            assertEquals("second", store.accessToken())
            assertEquals("second-refresh", store.refreshToken())
            store.clear()
            store.saveTokens("first", "secret")
            assertEquals(204, checkStatus())
            assertEquals("rotated", store.accessToken())
        } finally {
            resume.countDown()
            server.stop(0)
        }
    }
}

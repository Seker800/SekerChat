package com.sekerchat.android.core.realtime

import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.takeWhile
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import okhttp3.OkHttpClient

/** Run with the local backend publisher in scripts/test-realtime-burst.mjs. */
fun main() = runBlocking {
    val port = System.getenv("REALTIME_TEST_PORT").toInt()
    val count = System.getenv("REALTIME_TEST_COUNT").toInt()
    val http = OkHttpClient()
    val expected = mapOf(
        "browser" to count, "phone" to count, "slow" to count,
        "muted" to 0, "outsider" to 0,
    )
    withTimeout(60_000L) {
        val clients = expected.keys.associateWith { name ->
            RealtimeClient(http, { "ws://127.0.0.1:$port" }, { name }, this)
        }
        val readers = clients.map { (name, client) ->
            launch(start = CoroutineStart.UNDISPATCHED) {
                var received = 0
                client.events.takeWhile { it.eventId != "end" }.collect { event ->
                    received++
                    check(event.eventId == received.toString()) { "$name lost ordering at $received" }
                    if (name == "slow" && received % 10 == 0) delay(2)
                }
                check(received == expected.getValue(name)) { "$name received $received" }
                println("$name received $received")
            }
        }
        try {
            clients.values.forEach { it.start() }
            readers.joinAll()
        } finally {
            clients.values.forEach { it.stop() }
            http.connectionPool.evictAll()
            http.dispatcher.executorService.shutdown()
        }
    }
}

package com.sekerchat.android.core.realtime

import com.sekerchat.android.core.model.RealtimeEvent
import com.sekerchat.android.core.model.RealtimeParser
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.net.URLEncoder
import java.util.concurrent.atomic.AtomicBoolean

enum class RealtimeState { Disconnected, Connecting, Connected }

/** Supplies a single-use ticket for one connection attempt. */
fun interface RealtimeTicketProvider {
    suspend fun ticket(): String
}

/**
 * Long-lived WebSocket with exponential backoff.
 *
 * The socket is a delivery optimisation only: callers must be able to rebuild state from HTTP,
 * which is why a dropped connection only resets [state] and never touches business data.
 */
class RealtimeClient(
    private val client: OkHttpClient,
    private val wsUrlProvider: () -> String,
    private val ticketProvider: RealtimeTicketProvider,
    private val scope: CoroutineScope,
    private val log: (String) -> Unit = {},
) {
    private val _events = MutableSharedFlow<RealtimeEvent>(
        replay = 0,
        extraBufferCapacity = 256,
        onBufferOverflow = kotlinx.coroutines.channels.BufferOverflow.DROP_OLDEST,
    )
    val events: SharedFlow<RealtimeEvent> = _events.asSharedFlow()

    private val _state = MutableStateFlow(RealtimeState.Disconnected)
    val state: StateFlow<RealtimeState> = _state.asStateFlow()

    private val _failures = MutableStateFlow(0)
    val consecutiveFailures: StateFlow<Int> = _failures.asStateFlow()

    private var job: Job? = null

    @Synchronized
    fun start() {
        if (job?.isActive == true) return
        job = scope.launch { runLoop() }
    }

    @Synchronized
    fun stop() {
        job?.cancel()
        job = null
        _state.value = RealtimeState.Disconnected
    }

    private suspend fun runLoop() {
        var backoffMs = INITIAL_BACKOFF_MS
        while (scope.isActive) {
            _state.value = RealtimeState.Connecting
            var openedAt = 0L
            try {
                val ticket = ticketProvider.ticket()
                val base = wsUrlProvider()
                val url = "$base?ticket=${URLEncoder.encode(ticket, "UTF-8")}"
                log("connecting to $base")
                open(url).collect { event ->
                    if (event != null) {
                        _events.tryEmit(event)
                    } else {
                        openedAt = System.currentTimeMillis()
                        _state.value = RealtimeState.Connected
                        _failures.value = 0
                    }
                }
            } catch (cancelled: kotlinx.coroutines.CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                log("socket failed: ${error.javaClass.simpleName}: ${error.message}")
            }

            _state.value = RealtimeState.Disconnected
            // Only a connection that stayed up counts as healthy; otherwise keep backing off so a
            // flapping network cannot turn into a reconnect storm.
            val stayedConnected = openedAt > 0 && System.currentTimeMillis() - openedAt >= STABLE_CONNECTION_MS
            if (stayedConnected) {
                backoffMs = INITIAL_BACKOFF_MS
            } else {
                _failures.value += 1
                backoffMs = (backoffMs * 2).coerceAtMost(MAX_BACKOFF_MS)
            }
            delay(if (stayedConnected) INITIAL_BACKOFF_MS else backoffMs)
        }
    }

    /**
     * Emits `null` once the socket is open (a connect signal), then every parsed event.
     * Completes when the socket closes or fails, so the caller can decide on a retry.
     */
    private fun open(url: String): Flow<RealtimeEvent?> = callbackFlow {
        val request = Request.Builder().url(url).build()
        val closed = AtomicBoolean(false)

        val socket = client.newWebSocket(
            request,
            object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) {
                    log("onOpen code=${response.code}")
                    trySend(null)
                }

                override fun onMessage(webSocket: WebSocket, text: String) {
                    val event = RealtimeParser.parse(text)
                    if (event == null) {
                        log("dropped unparseable event: ${text.take(120)}")
                        return
                    }
                    log("event ${event.type}")
                    trySend(event)
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    log("onClosed code=$code reason=$reason")
                    if (closed.compareAndSet(false, true)) close()
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    log("onFailure code=${response?.code} ${t.javaClass.simpleName}: ${t.message}")
                    if (closed.compareAndSet(false, true)) close()
                }
            },
        )

        awaitClose { socket.cancel() }
    }

    private companion object {
        const val INITIAL_BACKOFF_MS = 1_000L
        const val MAX_BACKOFF_MS = 30_000L
        const val STABLE_CONNECTION_MS = 5_000L
    }
}

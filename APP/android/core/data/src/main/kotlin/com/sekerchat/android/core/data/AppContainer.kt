package com.sekerchat.android.core.data

import android.content.Context
import android.os.Build
import com.sekerchat.android.core.database.SekerChatDatabase
import com.sekerchat.android.core.network.SekerChatClient
import com.sekerchat.android.core.network.ServerAddress
import com.sekerchat.android.core.network.apiCall
import com.sekerchat.android.core.realtime.RealtimeClient
import com.sekerchat.android.core.realtime.RealtimeTicketProvider
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext
import java.util.concurrent.TimeUnit

/**
 * The single object graph.
 *
 * Constructed once by [com.sekerchat.android.SekerChatApp] and handed to screens; nothing
 * underneath builds its own client, database, or scope.
 */
class AppContainer(context: Context) {

    private val appContext: Context = context.applicationContext

    val applicationScope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    val database: SekerChatDatabase = SekerChatDatabase.build(appContext)
    val drafts: DraftStore = DraftStore()
    val remoteCache: RemoteCache by lazy { RemoteCache(database.remoteSnapshotDao()) }
    val profile: ProfileRepository by lazy { ProfileRepository(client, session, files) }
    val settings: SettingsStore = SettingsStore(appContext)
    val tokenStore: SecureTokenStore = SecureTokenStore(appContext)
    val address: ServerAddress = ServerAddress("")
    val client: SekerChatClient = SekerChatClient(address, tokenStore)

    val session: SessionManager = SessionManager(
        address = address,
        client = client,
        store = tokenStore,
        settings = settings,
        database = database,
        deviceName = defaultDeviceName(),
        clearAccountData = ::clearAccountData,
    )

    val groups: GroupsRepository = GroupsRepository(client, database.serverDao(), database.groupDao())

    val messages: MessagesRepository = MessagesRepository(
        client = client,
        messageDao = database.messageDao(),
        pendingDao = database.pendingSendDao(),
        readCursorDao = database.readCursorDao(),
    )

    val files: FilesRepository = FilesRepository(appContext, client) {
        (session.state.value as? SessionState.LoggedIn)?.user?.id
    }
    val attendance: AttendanceRepository = AttendanceRepository(client, remoteCache)
    val activeGroup: ActiveGroupTracker = ActiveGroupTracker()

    /** True while any activity is resumed; notifications are silenced for the visible conversation. */
    private val foreground = java.util.concurrent.atomic.AtomicBoolean(false)

    fun setForeground(value: Boolean) {
        foreground.set(value)
    }

    /** True while any activity is resumed; the notification service picks tone vs system alert. */
    val isAppForeground: Boolean get() = foreground.get()

    private val socketClient = client.bareClient.newBuilder()
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .pingInterval(30, TimeUnit.SECONDS)
        .build()

    val realtime: RealtimeClient = RealtimeClient(
        client = socketClient,
        wsUrlProvider = { address.realtimeUrl },
        ticketProvider = RealtimeTicketProvider { freshTicket() },
        scope = applicationScope,
        log = { message -> android.util.Log.d("Realtime", message) },
    )

    val coordinator: RealtimeCoordinator = RealtimeCoordinator(
        realtime = realtime,
        messages = messages,
        groups = groups,
        activeGroup = activeGroup,
        currentUserId = { (session.state.value as? SessionState.LoggedIn)?.user?.id },
        isAppForeground = { foreground.get() },
        scope = applicationScope,
    )

    val sessionState: StateFlow<SessionState> get() = session.state

    /** Entry point for the foreground service: keep the socket alive for notifications. */
    fun startRealtime() = coordinator.start()

    fun stopRealtime() = coordinator.stop()

    /**
     * Drops the current connection and reconnects from the shortest backoff.
     *
     * Used when the user taps "同步" on the disconnected banner: a半开 socket can look connected
     * while delivering nothing, and waiting for the backoff to notice takes too long.
     */
    fun reconnectRealtime() {
        stopRealtime()
        startRealtime()
    }

    suspend fun signOut() {
        stopRealtime()
        session.signOut()
    }

    private suspend fun clearAccountData() {
        stopRealtime()
        groups.resetSync()
        drafts.clearAll()
        activeGroup.set(null)
        withContext(Dispatchers.IO) {
            remoteCache.clear()
            database.clearAllTables()
            files.clearDownloads()
            onSignOutCleanup()
        }
    }

    /** Extra cleanup hook (image cache lives in the app layer) so it does not outlive the session. */
    var onSignOutCleanup: suspend () -> Unit = {}

    private suspend fun freshTicket(): String {
        val device = session.ensureAppDevice() ?: error("设备尚未注册，请重新登录。")
        return apiCall { client.api().realtimeTicket(device) }.ticket
    }

    private fun defaultDeviceName(): String {
        val manufacturer = Build.MANUFACTURER?.replaceFirstChar { it.uppercase() }.orEmpty()
        val model = Build.MODEL.orEmpty()
        return "$manufacturer $model".trim().ifBlank { "Android 设备" }
    }
}

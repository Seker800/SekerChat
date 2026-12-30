package com.sekerchat.android

import androidx.compose.ui.graphics.Brush
import androidx.compose.foundation.layout.PaddingValues
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Checklist
import androidx.compose.material.icons.filled.Forum
import androidx.compose.material.icons.filled.People
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.feature.attendance.AttendanceScreen
import com.sekerchat.android.feature.channels.ChannelListScreen
import com.sekerchat.android.feature.channels.DIRECT_MESSAGE_FILTER
import com.sekerchat.android.feature.channels.ServersScreen
import com.sekerchat.android.feature.settings.SettingsScreen
import kotlinx.coroutines.launch

@Composable
internal fun HomeScaffold(
    container: AppContainer,
    tab: Int,
    onTabChange: (Int) -> Unit,
    onOpenGroup: (String) -> Unit,
    onOpenGroupSettings: (String) -> Unit,
    onOpenProfile: () -> Unit,
    onOpenDiscover: () -> Unit,
    onOpenSubscriptions: () -> Unit,
    onOpenAlbum: () -> Unit,
    onOpenAttendanceReport: () -> Unit,
    onChangeServer: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    // Keep the last server filter independent from the direct-message tab.
    var filterKey by rememberSaveable { mutableStateOf<String?>(null) }

    val groups by container.groups.observeGroups().collectAsStateWithLifecycle(emptyList())
    val hasUnread = groups.any { !it.isArchived && !it.isDM && it.unreadCount > 0 }
    val hasDirectUnread = groups.any { !it.isArchived && it.isDM && it.unreadCount > 0 }
    var managingServers by rememberSaveable { mutableStateOf(false) }
    BackHandler(managingServers) { managingServers = false }
    var needsCheckIn by remember { mutableStateOf(false) }
    LaunchedEffect(tab) {
        runCatching { container.attendance.today() }
            .onSuccess { needsCheckIn = it.status == "NOT_CHECKED_IN" }
    }

    Scaffold(
        bottomBar = {
            NavigationBar(
                modifier = Modifier
                    .background(
                        Brush.verticalGradient(
                            listOf(
                                MaterialTheme.colorScheme.background.copy(alpha = 0f),
                                MaterialTheme.colorScheme.background,
                            ),
                        ),
                    )
                    .navigationBarsPadding().padding(horizontal = 18.dp, vertical = 8.dp)
                    .shadow(8.dp, RoundedCornerShape(40.dp)).clip(RoundedCornerShape(40.dp)),
                windowInsets = WindowInsets(0, 0, 0, 0),
                containerColor = MaterialTheme.colorScheme.surface.copy(alpha = 0.97f),
                tonalElevation = 0.dp,
            ) {
                NavigationBarItem(
                    selected = tab == 0,
                    onClick = { managingServers = false; onTabChange(0) },
                    icon = { TabIcon(Icons.Default.Forum, showDot = hasUnread) },
                    label = { Text("频道") },
                    colors = navItemColors(),
                )
                NavigationBarItem(
                    selected = tab == 1,
                    onClick = { managingServers = false; onTabChange(1) },
                    icon = { TabIcon(Icons.Default.People, showDot = hasDirectUnread) },
                    label = { Text("私聊") },
                    colors = navItemColors(),
                )
                NavigationBarItem(
                    selected = tab == 2,
                    onClick = { managingServers = false; onTabChange(2) },
                    icon = { TabIcon(Icons.Default.Checklist, showDot = needsCheckIn) },
                    label = { Text("打卡") },
                    colors = navItemColors(),
                )
                NavigationBarItem(
                    selected = tab == 3,
                    onClick = { managingServers = false; onTabChange(3) },
                    icon = { TabIcon(Icons.Default.Settings, showDot = false) },
                    label = { Text("我的") },
                    colors = navItemColors(),
                )
            }
        },
    ) { padding ->
        // Let cover art scroll behind the floating bar. Keep the last row fully reachable.
        val conversations = !managingServers && (tab == 0 || tab == 1)
        val insets = if (conversations) PaddingValues(top = padding.calculateTopPadding()) else padding
        Box(modifier = Modifier.fillMaxSize().padding(insets).consumeWindowInsets(padding)) {
            when {
                managingServers -> ServersScreen(
                    container = container,
                    activeFilter = if (tab == 1) DIRECT_MESSAGE_FILTER else filterKey,
                    onSelectFilter = { key ->
                        managingServers = false
                        if (key == DIRECT_MESSAGE_FILTER) {
                            onTabChange(1)
                        } else {
                            filterKey = key
                            onTabChange(0)
                        }
                    },
                    onOpenGroup = onOpenGroup,
                    onOpenDiscover = onOpenDiscover,
                )

                conversations -> ChannelListScreen(
                    bottomClearance = padding.calculateBottomPadding(),
                    container = container,
                    filterKey = if (tab == 1) DIRECT_MESSAGE_FILTER else filterKey,
                    onFilter = { filterKey = it },
                    onManageServers = { managingServers = true },
                    onOpenGroup = onOpenGroup,
                    onOpenGroupSettings = onOpenGroupSettings,
                )

                tab == 2 -> AttendanceScreen(
                    container = container,
                    onOpenTeamReport = onOpenAttendanceReport,
                )

                else -> SettingsScreen(
                    container = container,
                    onChangeServer = onChangeServer,
                    onOpenProfile = onOpenProfile,
                    onOpenSubscriptions = onOpenSubscriptions,
                    onOpenAlbum = onOpenAlbum,
                    onSignedOut = { scope.launch { container.session.bootstrap() } },
                )
            }
        }
    }
}


@Composable
private fun navItemColors() = androidx.compose.material3.NavigationBarItemDefaults.colors(
    selectedIconColor = MaterialTheme.colorScheme.primary,
    selectedTextColor = MaterialTheme.colorScheme.primary,
    unselectedIconColor = MaterialTheme.colorScheme.onSurfaceVariant,
    unselectedTextColor = MaterialTheme.colorScheme.onSurfaceVariant,
    indicatorColor = MaterialTheme.colorScheme.primary.copy(alpha = 0.12f),
)

/** Tab icon with the unread red dot, the way a messenger marks "something is waiting". */
@Composable
private fun TabIcon(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    showDot: Boolean,
) {
    androidx.compose.foundation.layout.Box {
        Icon(icon, contentDescription = null)
        if (showDot) {
            androidx.compose.foundation.layout.Box(
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .offset(x = 5.dp, y = (-2).dp)
                    .size(8.dp)
                    .clip(androidx.compose.foundation.shape.CircleShape)
                    .background(androidx.compose.ui.graphics.Color(0xFFFA5151)),
            )
        }
    }
}

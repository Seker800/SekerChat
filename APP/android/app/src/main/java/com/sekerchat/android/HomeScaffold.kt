package com.sekerchat.android

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Checklist
import androidx.compose.material.icons.filled.People
import androidx.compose.material.icons.filled.Forum
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.feature.attendance.AttendanceScreen
import com.sekerchat.android.feature.channels.ChannelListScreen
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
    // Server selection is a filter on the channel tab, not a place you navigate to.
    var filterKey by rememberSaveable { mutableStateOf<String?>(null) }

    val groups by container.groups.observeGroups().collectAsStateWithLifecycle(emptyList())
    val hasUnread = groups.any { !it.isArchived && it.unreadCount > 0 }
    var needsCheckIn by remember { mutableStateOf(false) }
    LaunchedEffect(tab) {
        runCatching { container.attendance.today() }
            .onSuccess { needsCheckIn = it.status == "NOT_CHECKED_IN" }
    }

    Scaffold(
        bottomBar = {
            NavigationBar(
                containerColor = MaterialTheme.colorScheme.surface,
                tonalElevation = 0.dp,
            ) {
                NavigationBarItem(
                    selected = tab == 0,
                    onClick = { onTabChange(0) },
                    icon = { TabIcon(Icons.Default.Forum, showDot = hasUnread) },
                    label = { Text("频道") },
                    colors = navItemColors(),
                )
                NavigationBarItem(
                    selected = tab == 1,
                    onClick = { onTabChange(1) },
                    icon = { TabIcon(Icons.Default.People, showDot = false) },
                    label = { Text("服务器") },
                    colors = navItemColors(),
                )
                NavigationBarItem(
                    selected = tab == 2,
                    onClick = { onTabChange(2) },
                    icon = { TabIcon(Icons.Default.Checklist, showDot = needsCheckIn) },
                    label = { Text("打卡") },
                    colors = navItemColors(),
                )
                NavigationBarItem(
                    selected = tab == 3,
                    onClick = { onTabChange(3) },
                    icon = { TabIcon(Icons.Default.Settings, showDot = false) },
                    label = { Text("设置") },
                    colors = navItemColors(),
                )
            }
        },
    ) { padding ->
        Box(modifier = Modifier.fillMaxSize().padding(padding)) {
            when (tab) {
                0 -> ChannelListScreen(
                    container = container,
                    filterKey = filterKey,
                    onClearFilter = { filterKey = null },
                    onOpenGroup = onOpenGroup,
                    onOpenGroupSettings = onOpenGroupSettings,
                )

                1 -> ServersScreen(
                    container = container,
                    activeFilter = filterKey,
                    onSelectFilter = { key ->
                        filterKey = if (filterKey == key) null else key
                        onTabChange(0)
                    },
                    onOpenGroup = onOpenGroup,
                    onOpenDiscover = onOpenDiscover,
                )

                2 -> AttendanceScreen(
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
    indicatorColor = androidx.compose.ui.graphics.Color.Transparent,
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

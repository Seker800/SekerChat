package com.sekerchat.android

import androidx.activity.compose.BackHandler
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.kyant.backdrop.backdrops.LayerBackdrop
import com.kyant.backdrop.backdrops.layerBackdrop
import com.kyant.backdrop.backdrops.rememberLayerBackdrop
import com.kyant.backdrop.drawBackdrop
import com.kyant.backdrop.effects.blur
import com.kyant.backdrop.effects.lens
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.ui.ChatIcons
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

    val backdrop = rememberLayerBackdrop()
    val conversations = !managingServers && tab in 0..1
    Scaffold(
        bottomBar = {
            WorkspaceDock(backdrop.takeIf { conversations }, tab, listOf(hasUnread, hasDirectUnread, needsCheckIn, false)) {
                managingServers = false
                onTabChange(it)
            }
        },
    ) { padding ->
        // Let cover art scroll behind the floating bar. Keep the last row fully reachable.
        val insets = if (conversations) PaddingValues(top = padding.calculateTopPadding()) else padding
        val source = if (conversations && android.os.Build.VERSION.SDK_INT >= 31) {
            Modifier.layerBackdrop(backdrop)
        } else {
            Modifier
        }
        Box(Modifier.fillMaxSize().padding(insets).consumeWindowInsets(padding).then(source)) {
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


private val destinations = listOf(
    "频道" to ChatIcons.channels, "私聊" to ChatIcons.chat,
    "打卡" to ChatIcons.calendar, "我的" to ChatIcons.person,
)

@Composable
private fun WorkspaceDock(
    backdrop: LayerBackdrop?,
    selected: Int,
    badges: List<Boolean>,
    onSelect: (Int) -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val dark = colors.background.luminance() < 0.5f
    val tint = colors.surface.copy(alpha = if (dark) 0.73f else 0.78f)
    val glass = if (backdrop != null && android.os.Build.VERSION.SDK_INT >= 31) {
        Modifier.drawBackdrop(
            backdrop = backdrop,
            shape = { CircleShape },
            effects = {
                blur(14.dp.toPx())
                lens(10.dp.toPx(), 14.dp.toPx())
            },
            onDrawSurface = { drawRect(tint) },
        )
    } else {
        Modifier.shadow(8.dp, CircleShape).background(colors.surface, CircleShape)
    }
    BoxWithConstraints(
        Modifier.fillMaxWidth()
            .background(Brush.verticalGradient(0.34f to colors.background.copy(alpha = 0f), 0.66f to colors.background))
            .navigationBarsPadding().padding(horizontal = 22.dp, vertical = 10.dp)
            .then(glass).clip(CircleShape).padding(5.dp),
    ) {
        val width = maxWidth / destinations.size
        val left by animateDpAsState(width * selected, spring(0.78f, 460f))
        Box(
            Modifier.offset { androidx.compose.ui.unit.IntOffset(left.roundToPx(), 0) }.width(width).height(54.dp)
                .background(colors.onSurface.copy(alpha = if (dark) 0.13f else 0.085f), CircleShape),
        )
        Row(Modifier.selectableGroup()) {
            destinations.forEachIndexed { index, (title, icon) ->
                val active = selected == index
                val foreground by animateColorAsState(if (active) colors.primary else colors.onSurface)
                Column(
                    Modifier.weight(1f).height(54.dp).clip(CircleShape)
                        .selectable(active, role = Role.Tab) { onSelect(index) },
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = androidx.compose.foundation.layout.Arrangement.Center,
                ) {
                    CompositionLocalProvider(LocalContentColor provides foreground) {
                        TabIcon(icon, badges[index])
                        Text(title, fontSize = 11.sp, lineHeight = 15.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }
    }
}

@Composable
private fun TabIcon(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    showDot: Boolean,
) {
    androidx.compose.foundation.layout.Box {
        Icon(icon, contentDescription = if (showDot) "有新动态" else null)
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

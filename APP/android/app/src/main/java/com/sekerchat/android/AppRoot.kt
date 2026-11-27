package com.sekerchat.android

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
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
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.data.SessionState
import com.sekerchat.android.core.model.ThemeMode
import com.sekerchat.android.core.ui.LoadingBox
import com.sekerchat.android.core.ui.SekerChatTheme
import com.sekerchat.android.feature.attendance.AttendanceScreen
import com.sekerchat.android.feature.auth.LoginScreen
import com.sekerchat.android.feature.auth.ServerSetupScreen
import com.sekerchat.android.feature.channels.ChannelListScreen
import com.sekerchat.android.feature.channels.GroupSettingsScreen
import com.sekerchat.android.feature.channels.ServersScreen
import com.sekerchat.android.feature.messages.MessageScreen
import com.sekerchat.android.feature.settings.SettingsScreen
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

@Composable
fun AppRoot(
    container: AppContainer,
    pendingGroupId: StateFlow<String?>,
    onGroupOpened: () -> Unit,
) {
    val session by container.sessionState.collectAsStateWithLifecycle()
    val theme by container.settings.themeMode.collectAsStateWithLifecycle(ThemeMode.Dark)
    val scope = rememberCoroutineScope()

    SekerChatTheme(theme) {
        Surface(modifier = Modifier.fillMaxSize()) {
            when (session) {
                is SessionState.Loading -> LoadingBox(label = "正在启动…")
                is SessionState.NeedsServer -> ServerSetupScreen(
                    container = container,
                    onReady = { scope.launch { container.session.bootstrap() } },
                    initialServerUrl = BuildConfig.DEFAULT_BASE_URL,
                )

                is SessionState.LoggedOut -> LoginScreen(container)
                is SessionState.LoggedIn -> WorkspaceRoot(container, pendingGroupId, onGroupOpened)
            }
        }
    }
}

@Composable
private fun WorkspaceRoot(
    container: AppContainer,
    pendingGroupId: StateFlow<String?>,
    onGroupOpened: () -> Unit,
) {
    val navController = rememberNavController()
    val context = LocalContext.current
    var tab by rememberSaveable { mutableIntStateOf(0) }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        val permissionLauncher = rememberLauncherForActivityResult(
            contract = ActivityResultContracts.RequestPermission(),
        ) { }
        LaunchedEffect(Unit) {
            val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED
            if (!granted) permissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    LaunchedEffect(pendingGroupId) {
        pendingGroupId.collect { groupId ->
            if (groupId != null) {
                navController.navigate("messages/$groupId") { launchSingleTop = true }
                // Consume the intent so tapping the same conversation twice still navigates.
                onGroupOpened()
            }
        }
    }

    // Push/pop horizontally like a native messenger: the next screen slides in from the right,
    // and dismissing it slides back to the right instead of appearing instantly.
    val slideSpec = androidx.compose.animation.core.tween<androidx.compose.ui.unit.IntOffset>(durationMillis = 260)
    NavHost(
        navController = navController,
        startDestination = "home",
        enterTransition = {
            androidx.compose.animation.slideInHorizontally(slideSpec) { it } +
                androidx.compose.animation.fadeIn(androidx.compose.animation.core.tween(180))
        },
        exitTransition = {
            androidx.compose.animation.slideOutHorizontally(slideSpec) { -it / 4 } +
                androidx.compose.animation.fadeOut(androidx.compose.animation.core.tween(180))
        },
        popEnterTransition = {
            androidx.compose.animation.slideInHorizontally(slideSpec) { -it / 4 } +
                androidx.compose.animation.fadeIn(androidx.compose.animation.core.tween(180))
        },
        popExitTransition = {
            androidx.compose.animation.slideOutHorizontally(slideSpec) { it } +
                androidx.compose.animation.fadeOut(androidx.compose.animation.core.tween(180))
        },
    ) {
        composable("home") {
            HomeScaffold(
                container = container,
                tab = tab,
                onTabChange = { tab = it },
                onOpenGroup = { groupId ->
                    navController.navigate("messages/$groupId") { launchSingleTop = true }
                },
                onOpenGroupSettings = { groupId ->
                    navController.navigate("groupSettings/$groupId") { launchSingleTop = true }
                },
                onOpenProfile = {
                    navController.navigate("profile") { launchSingleTop = true }
                },
                onOpenDiscover = {
                    navController.navigate("discover") { launchSingleTop = true }
                },
                onOpenSubscriptions = { navController.navigate("subscriptions") { launchSingleTop = true } },
                onOpenAlbum = { navController.navigate("album") { launchSingleTop = true } },
                onOpenAttendanceReport = {
                    navController.navigate("attendanceReport") { launchSingleTop = true }
                },
                onChangeServer = { navController.navigate("serverSetup") },
            )
        }

        composable(
            route = "messages/{groupId}",
            arguments = listOf(navArgument("groupId") { type = NavType.StringType }),
        ) { entry ->
            val groupId = entry.arguments?.getString("groupId") ?: return@composable
            com.sekerchat.android.core.ui.SwipeBackBox(onBack = { navController.popBackStack() }) {
                MessageScreen(
                    container = container,
                    groupId = groupId,
                    onBack = { navController.popBackStack() },
                    onOpenGroupSettings = {
                        navController.navigate("groupSettings/$groupId") { launchSingleTop = true }
                    },
                )
            }
        }

        composable(
            route = "groupSettings/{groupId}",
            arguments = listOf(navArgument("groupId") { type = NavType.StringType }),
        ) { entry ->
            val groupId = entry.arguments?.getString("groupId") ?: return@composable
            com.sekerchat.android.core.ui.SwipeBackBox(onBack = { navController.popBackStack() }) {
                GroupSettingsScreen(
                    container = container,
                    groupId = groupId,
                    onBack = { navController.popBackStack() },
                )
            }
        }

        composable("discover") {
            com.sekerchat.android.feature.channels.DiscoverScreen(
                container = container,
                onBack = { navController.popBackStack() },
                onOpenGroup = { groupId ->
                    navController.navigate("messages/$groupId") { launchSingleTop = true }
                },
            )
        }

        composable("profile") {
            com.sekerchat.android.feature.settings.ProfileScreen(
                container = container,
                onBack = { navController.popBackStack() },
            )
        }


        composable("attendanceReport") {
            com.sekerchat.android.feature.attendance.AttendanceReportScreen(
                container = container,
                onBack = { navController.popBackStack() },
                onOpenMonthly = {
                    navController.navigate("attendanceMonthly") { launchSingleTop = true }
                },
            )
        }

        composable("attendanceMonthly") {
            com.sekerchat.android.feature.attendance.MonthlyReportScreen(
                container = container,
                onBack = { navController.popBackStack() },
            )
        }

        composable("subscriptions") {
            com.sekerchat.android.core.ui.SwipeBackBox(onBack = { navController.popBackStack() }) {
                com.sekerchat.android.feature.extra.SubscriptionsScreen(
                    container = container,
                    onBack = { navController.popBackStack() },
                    onOpenPost = { postId ->
                        navController.navigate("subscriptions/post/$postId") { launchSingleTop = true }
                    },
                )
            }
        }

        composable(
            route = "subscriptions/post/{postId}",
            arguments = listOf(navArgument("postId") { type = NavType.StringType }),
        ) { entry ->
            val postId = entry.arguments?.getString("postId") ?: return@composable
            com.sekerchat.android.core.ui.SwipeBackBox(onBack = { navController.popBackStack() }) {
                com.sekerchat.android.feature.extra.SubscriptionPostScreen(
                    container = container,
                    postId = postId,
                    onBack = { navController.popBackStack() },
                )
            }
        }

        composable("album") {
            com.sekerchat.android.core.ui.SwipeBackBox(onBack = { navController.popBackStack() }) {
                com.sekerchat.android.feature.extra.AlbumScreen(
                    container = container,
                    onBack = { navController.popBackStack() },
                )
            }
        }

        composable(
            route = "fileShare/{groupId}/{fileId}",
            arguments = listOf(
                navArgument("groupId") { type = NavType.StringType },
                navArgument("fileId") { type = NavType.StringType },
            ),
        ) { entry ->
            val groupId = entry.arguments?.getString("groupId") ?: return@composable
            val fileId = entry.arguments?.getString("fileId") ?: return@composable
            com.sekerchat.android.core.ui.SwipeBackBox(onBack = { navController.popBackStack() }) {
                com.sekerchat.android.feature.extra.FileShareScreen(
                    container = container,
                    groupId = groupId,
                    fileId = fileId,
                    onBack = { navController.popBackStack() },
                )
            }
        }


        composable(
            route = "groupArtifacts/{groupId}",
            arguments = listOf(navArgument("groupId") { type = NavType.StringType }),
        ) { entry ->
            val groupId = entry.arguments?.getString("groupId") ?: return@composable
            com.sekerchat.android.core.ui.SwipeBackBox(onBack = { navController.popBackStack() }) {
                com.sekerchat.android.feature.extra.ArtifactsScreen(
                    container = container,
                    groupId = groupId,
                    onBack = { navController.popBackStack() },
                )
            }
        }

        composable(
            route = "groupTasks/{groupId}",
            arguments = listOf(navArgument("groupId") { type = NavType.StringType }),
        ) { entry ->
            val groupId = entry.arguments?.getString("groupId") ?: return@composable
            com.sekerchat.android.core.ui.SwipeBackBox(onBack = { navController.popBackStack() }) {
                com.sekerchat.android.feature.extra.TasksScreen(
                    container = container,
                    groupId = groupId,
                    onBack = { navController.popBackStack() },
                )
            }
        }

        composable(
            route = "groupWorkState/{groupId}",
            arguments = listOf(navArgument("groupId") { type = NavType.StringType }),
        ) { entry ->
            val groupId = entry.arguments?.getString("groupId") ?: return@composable
            com.sekerchat.android.core.ui.SwipeBackBox(onBack = { navController.popBackStack() }) {
                com.sekerchat.android.feature.extra.WorkStateScreen(
                    container = container,
                    groupId = groupId,
                    onBack = { navController.popBackStack() },
                )
            }
        }

        composable(
            route = "groupActivity/{groupId}",
            arguments = listOf(navArgument("groupId") { type = NavType.StringType }),
        ) { entry ->
            val groupId = entry.arguments?.getString("groupId") ?: return@composable
            com.sekerchat.android.core.ui.SwipeBackBox(onBack = { navController.popBackStack() }) {
                com.sekerchat.android.feature.extra.ActivityCalendarScreen(
                    container = container,
                    groupId = groupId,
                    onBack = { navController.popBackStack() },
                )
            }
        }

        composable("serverSetup") {
            ServerSetupScreen(
                container = container,
                onReady = {
                    // Credentials belong to the previous server; switching hosts must sign out.
                    // Run on the application scope: this destination is about to leave the back stack.
                    container.applicationScope.launch { container.signOut() }
                    navController.popBackStack()
                },
            )
        }
    }
}

@Composable
private fun HomeScaffold(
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

package com.sekerchat.android

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Checklist
import androidx.compose.material.icons.filled.Forum
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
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
import com.sekerchat.android.core.notifications.RealtimeService
import com.sekerchat.android.core.ui.LoadingBox
import com.sekerchat.android.core.ui.SekerChatTheme
import com.sekerchat.android.feature.attendance.AttendanceScreen
import com.sekerchat.android.feature.auth.LoginScreen
import com.sekerchat.android.feature.auth.ServerSetupScreen
import com.sekerchat.android.feature.channels.ChannelListScreen
import com.sekerchat.android.feature.channels.GroupSettingsScreen
import com.sekerchat.android.feature.messages.MessageScreen
import com.sekerchat.android.feature.settings.SettingsScreen
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

@Composable
fun AppRoot(container: AppContainer, pendingGroupId: StateFlow<String?>) {
    val session by container.sessionState.collectAsStateWithLifecycle()
    val theme by container.settings.themeMode.collectAsStateWithLifecycle(ThemeMode.System)
    val scope = rememberCoroutineScope()

    SekerChatTheme(theme) {
        Surface(modifier = Modifier.fillMaxSize()) {
            when (session) {
                is SessionState.Loading -> LoadingBox(label = "正在启动…")
                is SessionState.NeedsServer -> ServerSetupScreen(
                    container = container,
                    onReady = { scope.launch { container.session.bootstrap() } },
                )

                is SessionState.LoggedOut -> LoginScreen(container)
                is SessionState.LoggedIn -> WorkspaceRoot(container, pendingGroupId)
            }
        }
    }
}

@Composable
private fun WorkspaceRoot(container: AppContainer, pendingGroupId: StateFlow<String?>) {
    val navController = rememberNavController()
    val context = LocalContext.current
    var tab by rememberSaveable { mutableIntStateOf(0) }

    // The socket keeps running while the app is backgrounded, so notifications arrive.
    LaunchedEffect(Unit) {
        runCatching {
            ContextCompat.startForegroundService(
                context,
                Intent(context, RealtimeService::class.java),
            )
        }
    }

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
            if (groupId != null) navController.navigate("messages/$groupId")
        }
    }

    NavHost(navController = navController, startDestination = "home") {
        composable("home") {
            HomeScaffold(
                container = container,
                tab = tab,
                onTabChange = { tab = it },
                onOpenGroup = { groupId -> navController.navigate("messages/$groupId") },
                onOpenGroupSettings = { groupId -> navController.navigate("groupSettings/$groupId") },
                onChangeServer = { navController.navigate("serverSetup") },
            )
        }

        composable(
            route = "messages/{groupId}",
            arguments = listOf(navArgument("groupId") { type = NavType.StringType }),
        ) { entry ->
            val groupId = entry.arguments?.getString("groupId") ?: return@composable
            MessageScreen(
                container = container,
                groupId = groupId,
                onBack = { navController.popBackStack() },
                onOpenGroupSettings = { navController.navigate("groupSettings/$groupId") },
            )
        }

        composable(
            route = "groupSettings/{groupId}",
            arguments = listOf(navArgument("groupId") { type = NavType.StringType }),
        ) { entry ->
            val groupId = entry.arguments?.getString("groupId") ?: return@composable
            GroupSettingsScreen(
                container = container,
                groupId = groupId,
                onBack = { navController.popBackStack() },
            )
        }

        composable("serverSetup") {
            ServerSetupScreen(
                container = container,
                onReady = {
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
    onChangeServer: () -> Unit,
) {
    val scope = rememberCoroutineScope()

    Scaffold(
        bottomBar = {
            NavigationBar {
                NavigationBarItem(
                    selected = tab == 0,
                    onClick = { onTabChange(0) },
                    icon = { Icon(Icons.Default.Forum, contentDescription = null) },
                    label = { Text("频道") },
                )
                NavigationBarItem(
                    selected = tab == 1,
                    onClick = { onTabChange(1) },
                    icon = { Icon(Icons.Default.Checklist, contentDescription = null) },
                    label = { Text("打卡") },
                )
                NavigationBarItem(
                    selected = tab == 2,
                    onClick = { onTabChange(2) },
                    icon = { Icon(Icons.Default.Settings, contentDescription = null) },
                    label = { Text("设置") },
                )
            }
        },
    ) { padding ->
        Box(modifier = Modifier.fillMaxSize().padding(padding)) {
            when (tab) {
                0 -> ChannelListScreen(
                    container = container,
                    onOpenGroup = onOpenGroup,
                    onOpenGroupSettings = onOpenGroupSettings,
                    onOpenSettings = { onTabChange(2) },
                )

                1 -> AttendanceScreen(container = container)

                else -> SettingsScreen(
                    container = container,
                    onChangeServer = onChangeServer,
                    onSignedOut = { scope.launch { container.session.bootstrap() } },
                )
            }
        }
    }
}

package com.sekerchat.android

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.foundation.layout.offset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.feature.auth.ServerSetupScreen
import com.sekerchat.android.feature.channels.GroupSettingsScreen
import com.sekerchat.android.feature.messages.MessageScreen
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

@Composable
internal fun WorkspaceRoot(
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

    // Coordinated horizontal push/pop without any alpha fade: the outgoing page slides fully, the
    // page underneath slides a third of the way the opposite direction (parallax). Fading is what
    // made two layers show through each other, so only translation is used here.
    val slide = androidx.compose.animation.core.tween<androidx.compose.ui.unit.IntOffset>(durationMillis = 280)
    // Android 16 forces predictive back: the manifest opt-out is ignored, so the system animates
    // its own shrink. Taking over the gesture lets the page follow the finger with a slide instead.
    var gestureProgress by remember { mutableFloatStateOf(0f) }
    val gestureWidth = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp
    val gestureDensity = androidx.compose.ui.platform.LocalDensity.current
    val canGoBack = navController.currentBackStackEntry != null &&
        navController.previousBackStackEntry != null
    androidx.activity.compose.PredictiveBackHandler(enabled = canGoBack) { events ->
        try {
            events.collect { event -> gestureProgress = event.progress.coerceIn(0f, 1f) }
        } finally {
            gestureProgress = 0f
        }
    }

    NavHost(
        modifier = androidx.compose.ui.Modifier.offset {
            androidx.compose.ui.unit.IntOffset(
                (gestureProgress * with(gestureDensity) { gestureWidth.dp.toPx() }).toInt(),
                0,
            )
        },
        navController = navController,
        startDestination = "home",
        enterTransition = {
            androidx.compose.animation.slideInHorizontally(slide) { it }
        },
        exitTransition = {
            androidx.compose.animation.slideOutHorizontally(slide) { -it / 3 }
        },
        popEnterTransition = {
            if (gestureProgress > 0.01f) {
                androidx.compose.animation.EnterTransition.None
            } else {
                androidx.compose.animation.slideInHorizontally(slide) { -it / 3 }
            }
        },
        popExitTransition = {
            if (gestureProgress > 0.01f) {
                androidx.compose.animation.ExitTransition.None
            } else {
                androidx.compose.animation.slideOutHorizontally(slide) { it }
            }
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
            MessageScreen(
                container = container,
                groupId = groupId,
                onBack = { navController.popBackStack() },
                onOpenGroupSettings = {
                    navController.navigate("groupSettings/$groupId") { launchSingleTop = true }
                },
                onOpenFileShare = { fileId, _ ->
                    navController.navigate("fileShare/$groupId/$fileId") { launchSingleTop = true }
                },
                onOpenArtifacts = {
                    navController.navigate("groupArtifacts/$groupId") { launchSingleTop = true }
                },
                onOpenTasks = {
                    navController.navigate("groupTasks/$groupId") { launchSingleTop = true }
                },
                onOpenWorkState = {
                    navController.navigate("groupWorkState/$groupId") { launchSingleTop = true }
                },
                onOpenActivity = {
                    navController.navigate("groupActivity/$groupId") { launchSingleTop = true }
                },
            )
        }

        composable(
            route = "groupSettings/{groupId}",
            arguments = listOf(navArgument("groupId") { type = NavType.StringType }),
        ) { entry ->
            val groupId = entry.arguments?.getString("groupId") ?: return@composable
            GroupSettingsScreen(
                container = container,
                onOpenArtifacts = { navController.navigate("groupArtifacts/$groupId") { launchSingleTop = true } },
                onOpenWorkState = { navController.navigate("groupWorkState/$groupId") { launchSingleTop = true } },
                onOpenActivity = { navController.navigate("groupActivity/$groupId") { launchSingleTop = true } },
                groupId = groupId,
                onBack = { navController.popBackStack() },
            )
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


        if (com.sekerchat.android.core.ui.AppFeatures.ATTENDANCE_REPORT) {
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
        }

        if (com.sekerchat.android.core.ui.AppFeatures.CONTENT_SURFACES) {
        composable("subscriptions") {
            com.sekerchat.android.feature.extra.SubscriptionsScreen(
                container = container,
                onBack = { navController.popBackStack() },
                onOpenPost = { postId ->
                    navController.navigate("subscriptions/post/$postId") { launchSingleTop = true }
                },
            )
        }

        composable(
            route = "subscriptions/post/{postId}",
            arguments = listOf(navArgument("postId") { type = NavType.StringType }),
        ) { entry ->
            val postId = entry.arguments?.getString("postId") ?: return@composable
            com.sekerchat.android.feature.extra.SubscriptionPostScreen(
                container = container,
                postId = postId,
                onBack = { navController.popBackStack() },
            )
        }

        composable("album") {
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
            com.sekerchat.android.feature.extra.FileShareScreen(
                container = container,
                groupId = groupId,
                fileId = fileId,
                onBack = { navController.popBackStack() },
            )
        }


        composable(
            route = "groupArtifacts/{groupId}",
            arguments = listOf(navArgument("groupId") { type = NavType.StringType }),
        ) { entry ->
            val groupId = entry.arguments?.getString("groupId") ?: return@composable
            com.sekerchat.android.feature.extra.ArtifactsScreen(
                container = container,
                groupId = groupId,
                onBack = { navController.popBackStack() },
            )
        }

        composable(
            route = "groupTasks/{groupId}",
            arguments = listOf(navArgument("groupId") { type = NavType.StringType }),
        ) { entry ->
            val groupId = entry.arguments?.getString("groupId") ?: return@composable
            com.sekerchat.android.feature.extra.TasksScreen(
                container = container,
                groupId = groupId,
                onBack = { navController.popBackStack() },
            )
        }

        composable(
            route = "groupWorkState/{groupId}",
            arguments = listOf(navArgument("groupId") { type = NavType.StringType }),
        ) { entry ->
            val groupId = entry.arguments?.getString("groupId") ?: return@composable
            com.sekerchat.android.feature.extra.WorkStateScreen(
                container = container,
                groupId = groupId,
                onBack = { navController.popBackStack() },
            )
        }

        composable(
            route = "groupActivity/{groupId}",
            arguments = listOf(navArgument("groupId") { type = NavType.StringType }),
        ) { entry ->
            val groupId = entry.arguments?.getString("groupId") ?: return@composable
            com.sekerchat.android.feature.extra.ActivityCalendarScreen(
                container = container,
                groupId = groupId,
                onBack = { navController.popBackStack() },
            )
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

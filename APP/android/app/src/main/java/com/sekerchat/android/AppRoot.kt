package com.sekerchat.android

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.data.SessionState
import com.sekerchat.android.core.model.ThemeMode
import com.sekerchat.android.core.ui.LoadingBox
import com.sekerchat.android.core.ui.SekerChatTheme
import com.sekerchat.android.feature.auth.LoginScreen
import com.sekerchat.android.feature.auth.ServerSetupScreen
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

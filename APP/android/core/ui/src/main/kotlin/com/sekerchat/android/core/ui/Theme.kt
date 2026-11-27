package com.sekerchat.android.core.ui

import android.app.Activity
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat
import com.sekerchat.android.core.model.ThemeMode

// Fixed palette: the product deliberately mirrors the messenger look instead of deriving colours
// from the wallpaper, so light and dark are predictable on every device.
private val WeChatGreen = Color(0xFF07C160)

private val LightColors = lightColorScheme(
    primary = WeChatGreen,
    onPrimary = Color.White,
    primaryContainer = Color(0xFF95EC69),
    onPrimaryContainer = Color(0xFF191919),
    secondary = Color(0xFF576B95),
    background = Color(0xFFEDEDED),
    onBackground = Color(0xFF191919),
    surface = Color.White,
    onSurface = Color(0xFF191919),
    surfaceVariant = Color(0xFFF2F2F2),
    onSurfaceVariant = Color(0xFF888888),
    surfaceContainerHigh = Color(0xFFF7F7F7),
    outline = Color(0xFFE5E5E5),
    error = Color(0xFFFA5151),
)

private val DarkColors = darkColorScheme(
    primary = WeChatGreen,
    onPrimary = Color.White,
    primaryContainer = Color(0xFF2A5B3A),
    onPrimaryContainer = Color(0xFFD8F0D0),
    secondary = Color(0xFF7D90B8),
    background = Color(0xFF111111),
    onBackground = Color(0xFFD8D8D8),
    surface = Color(0xFF191919),
    onSurface = Color(0xFFD8D8D8),
    surfaceVariant = Color(0xFF2C2C2C),
    onSurfaceVariant = Color(0xFF8A8A8A),
    surfaceContainerHigh = Color(0xFF1F1F1F),
    outline = Color(0xFF2E2E2E),
    error = Color(0xFFFA5151),
)

@Immutable
data class ChatColors(
    val ownBubble: Color,
    val ownText: Color,
    val otherBubble: Color,
    val otherText: Color,
    val listBackground: Color,
)

private val LightChatColors = ChatColors(
    ownBubble = Color(0xFF95EC69),
    ownText = Color(0xFF191919),
    otherBubble = Color.White,
    otherText = Color(0xFF191919),
    listBackground = Color(0xFFEDEDED),
)

private val DarkChatColors = ChatColors(
    ownBubble = Color(0xFF2A5B3A),
    ownText = Color(0xFFD8F0D0),
    otherBubble = Color(0xFF2C2C2C),
    otherText = Color(0xFFD8D8D8),
    listBackground = Color(0xFF111111),
)

val LocalChatColors = staticCompositionLocalOf { LightChatColors }

@Composable
fun SekerChatTheme(mode: ThemeMode, content: @Composable () -> Unit) {
    val dark = when (mode) {
        ThemeMode.System -> isSystemInDarkTheme()
        ThemeMode.Light -> false
        ThemeMode.Dark -> true
    }
    val context = androidx.compose.ui.platform.LocalContext.current
    val colors = if (dark) DarkColors else LightColors
    val chatColors = if (dark) DarkChatColors else LightChatColors

    // With a dark app on a light system the default edge-to-edge icons would be dark-on-dark.
    val view = LocalView.current
    if (!view.isInEditMode) {
        val activity = context as? Activity
        SideEffect {
            if (activity != null) {
                WindowCompat.getInsetsController(activity.window, view).apply {
                    isAppearanceLightStatusBars = !dark
                    isAppearanceLightNavigationBars = !dark
                }
            }
        }
    }

    CompositionLocalProvider(LocalChatColors provides chatColors) {
        MaterialTheme(colorScheme = colors, content = content)
    }
}

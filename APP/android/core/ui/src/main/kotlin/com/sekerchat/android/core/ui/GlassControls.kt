package com.sekerchat.android.core.ui

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp

/** A single rounded stroke weight for the compact controls and the floating dock. */
object ChatIcons {
    private fun line(name: String, path: String, mirror: Boolean = false) =
        ImageVector.Builder(name, 24.dp, 24.dp, 24f, 24f, autoMirror = mirror)
            .addPath(
                pathData = addPathNodes(path),
                stroke = SolidColor(Color.Black),
                strokeLineWidth = 1.85f,
                strokeLineCap = StrokeCap.Round,
                strokeLineJoin = StrokeJoin.Round,
            ).build()

    val channels = line("Channels", "M5 3H8Q10 3 10 5V8Q10 10 8 10H5Q3 10 3 8V5Q3 3 5 3Z M16 3H19Q21 3 21 5V8Q21 10 19 10H16Q14 10 14 8V5Q14 3 16 3Z M5 14H8Q10 14 10 16V19Q10 21 8 21H5Q3 21 3 19V16Q3 14 5 14Z M16 14H19Q21 14 21 16V19Q21 21 19 21H16Q14 21 14 19V16Q14 14 16 14Z")
    val chat = line("Chat", "M7 19L3 21L4.3 16.2C-1 10 4 3 12 3C25 3 25 20 12 20Q9 20 7 19Z")
    val calendar = line("Calendar", "M7 2V6M17 2V6M3 9H21M6 4H18Q21 4 21 7V18Q21 21 18 21H6Q3 21 3 18V7Q3 4 6 4ZM9 15L11 17L16 12")
    val person = line("Person", "M8 7A4 4 0 1 1 16 7A4 4 0 1 1 8 7M4.5 21C4.5 12 19.5 12 19.5 21Z")
    val back = line("Back", "M15 4L7 12L15 20", true)
    val next = line("Next", "M9 5L16 12L9 19", true)
    val search = line("Search", "M3 10A7 7 0 1 1 17 10A7 7 0 1 1 3 10M15 15L21 21")
    val moon = line("Moon", "M10 3A9 9 0 1 0 21 14A9 9 0 0 1 10 3Z")
    val sun = line("Sun", "M8 12A4 4 0 1 1 16 12A4 4 0 1 1 8 12M12 2V4M12 20V22M2 12H4M20 12H22M5 5L6.5 6.5M17.5 17.5L19 19M5 19L6.5 17.5M17.5 6.5L19 5")
    val more = line("More", "M4.5 12h1M11.5 12h1M18.5 12h1")
    val add = line("Add", "M4 12H20M12 4V20")
    val send = line("Send", "M12 20V4M5 11L12 4L19 11")
    val inbox = line("Inbox", "M3 13L6 5H18L21 13V19H3ZM3 13H8L10 16H14L16 13H21")
    val box = line("Box", "M3 7L12 2L21 7V17L12 22L3 17ZM3 7L12 12L21 7M12 12V22")
    val activity = line("Activity", "M2 12H7L10 3L14 21L17 12H22")
}

@Composable
fun GlassButton(icon: ImageVector, label: String, onClick: () -> Unit) {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) 0.90f else 1f, spring(0.68f, 520f))
    val colors = MaterialTheme.colorScheme
    val light = colors.surface.luminance() > 0.5f
    val rim = Brush.verticalGradient(
        listOf(Color.White.copy(alpha = if (light) 0.96f else 0.24f), Color.White.copy(alpha = 0.04f)),
    )
    Box(
        Modifier.size(48.dp).clickable(
            interactionSource = interaction, indication = null,
            role = Role.Button, onClick = onClick,
        ),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            Modifier.size(40.dp).scale(scale)
                .shadow(5.dp, CircleShape, spotColor = Color(0x40334362))
                .background(colors.surface, CircleShape).border(1.dp, rim, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            Icon(icon, label, Modifier.size(21.dp), tint = colors.onSurface)
        }
    }
}

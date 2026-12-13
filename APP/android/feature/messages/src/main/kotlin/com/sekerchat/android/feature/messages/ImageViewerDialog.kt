package com.sekerchat.android.feature.messages

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.window.DialogProperties
import com.sekerchat.android.core.model.Attachment
import com.sekerchat.android.core.ui.RemoteImage

@Composable
internal fun ImageViewerDialog(
    attachment: Attachment,
    resolveUrl: (String?) -> String?,
    actions: List<AttachmentMenuAction>,
    onDismiss: () -> Unit,
) {
    var scale by remember { mutableStateOf(1f) }
    var offsetX by remember { mutableStateOf(0f) }
    var offsetY by remember { mutableStateOf(0f) }
    var menuAnchor by remember { mutableStateOf<Offset?>(null) }

    com.sekerchat.android.core.ui.SlideDialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black)
                .pointerInput(Unit) {
                    detectTransformGestures { _, pan, zoom, _ ->
                        scale = (scale * zoom).coerceIn(1f, 5f)
                        if (scale > 1f) {
                            offsetX += pan.x
                            offsetY += pan.y
                        } else {
                            offsetX = 0f
                            offsetY = 0f
                        }
                    }
                }
                .pointerInput(Unit) {
                    detectTapGestures(
                        onTap = { onDismiss() },
                        onLongPress = { offset -> menuAnchor = offset },
                    )
                },
            contentAlignment = Alignment.Center,
        ) {
            RemoteImage(
                url = resolveUrl(attachment.contentUrl),
                contentDescription = attachment.originalName,
                modifier = Modifier
                    .fillMaxSize()
                    .graphicsLayer {
                        scaleX = scale
                        scaleY = scale
                        translationX = offsetX
                        translationY = offsetY
                    },
                contentScale = ContentScale.Fit,
                targetPx = 1536,
            )
        }

        menuAnchor?.let { anchor ->
            AttachmentMenu(
                anchorX = anchor.x,
                anchorY = anchor.y,
                actions = actions,
                onDismiss = { menuAnchor = null },
            )
        }
    }
}

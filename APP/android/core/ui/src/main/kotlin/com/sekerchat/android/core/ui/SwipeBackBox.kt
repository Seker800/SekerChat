package com.sekerchat.android.core.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.horizontalDrag
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.unit.IntOffset
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

/**
 * Edge-swipe back, the way a messenger does it: the page follows the finger and completing the
 * gesture pops the screen. Only drags starting within [edgeWidthDp] of the left edge engage, so
 * vertical scrolling and in-page horizontal gestures keep working.
 */
@Composable
fun SwipeBackBox(
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
    edgeWidthDp: Int = 28,
    content: @Composable () -> Unit,
) {
    val offsetX = remember { Animatable(0f) }
    val scope = rememberCoroutineScope()
    var widthPx = 1f

    Box(
        modifier = modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .onSizeChanged { widthPx = it.width.toFloat().coerceAtLeast(1f) }
            .pointerInput(onBack) {
                val edgePx = edgeWidthDp * density
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false)
                    if (down.position.x > edgePx) return@awaitEachGesture

                    var dragged = false
                    horizontalDrag(down.id) { change ->
                        val delta = change.positionChange().x
                        if (!dragged && delta <= 0f) return@horizontalDrag
                        dragged = true
                        change.consume()
                        scope.launch {
                            offsetX.snapTo((offsetX.value + delta).coerceIn(0f, widthPx))
                        }
                    }

                    if (!dragged) return@awaitEachGesture
                    if (offsetX.value > widthPx * 0.28f) {
                        onBack()
                        scope.launch { offsetX.snapTo(0f) }
                    } else {
                        scope.launch { offsetX.animateTo(0f) }
                    }
                }
            }
            .offset { IntOffset(offsetX.value.roundToInt(), 0) },
    ) {
        content()
    }
}

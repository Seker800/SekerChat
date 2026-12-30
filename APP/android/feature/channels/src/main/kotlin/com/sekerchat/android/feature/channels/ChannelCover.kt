package com.sekerchat.android.feature.channels

import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.NotificationsOff
import androidx.compose.material3.Badge
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sekerchat.android.core.model.Group
import com.sekerchat.android.core.ui.RemoteImage

internal val Group.hasCover: Boolean
    get() = !isDM && !coverImage?.fileId.isNullOrBlank()

@Composable
internal fun ChannelCover(group: Group, modifier: Modifier = Modifier, time: String? = null) {
    val cover = group.coverImage ?: return
    val resource = if (cover.hasThumbnail) "thumbnail" else "content"
    val url = "/api/groups/${Uri.encode(group.id)}/files/${Uri.encode(cover.fileId)}/$resource"
    Box(
        Modifier.fillMaxWidth().aspectRatio(3f).clip(RoundedCornerShape(18.dp))
            .background(MaterialTheme.colorScheme.primaryContainer).then(modifier),
    ) {
        RemoteImage(url, null, Modifier.matchParentSize(), targetPx = 1080)
        Box(
            Modifier.matchParentSize().background(
                Brush.verticalGradient(0.36f to Color.Transparent, 0.74f to Color(0x99050916), 1f to Color(0xE6050916)),
            ),
        )
        Row(
            Modifier.align(Alignment.BottomStart).fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (group.notificationsMuted) {
                Icon(Icons.Default.NotificationsOff, "已静音", Modifier.size(16.dp), tint = Color.White)
            }
            Text(
                group.name, Modifier.weight(1f), color = Color.White,
                fontWeight = FontWeight.Bold, fontSize = if (time == null) 22.sp else 18.sp,
                maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
            if (time != null) {
                Text(time, color = Color.White, fontSize = 12.sp, maxLines = 1)
                if (group.unreadCount > 0) {
                    Badge(containerColor = Color(0xFFE72844), contentColor = Color.White) {
                        Text(if (group.unreadCount > 99) "99+" else group.unreadCount.toString(), fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}

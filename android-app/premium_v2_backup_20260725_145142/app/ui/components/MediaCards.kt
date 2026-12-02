package com.salicinema.app.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.salicinema.app.data.CatalogItem
import com.salicinema.app.ui.theme.SaliBlue
import com.salicinema.app.ui.theme.SaliGreen
import com.salicinema.app.ui.theme.SaliMuted
import com.salicinema.app.ui.theme.SaliSurface
import com.salicinema.app.ui.theme.SaliStroke

@Composable
fun LandscapeMediaCard(item: CatalogItem, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Column(modifier = modifier.width(174.dp)) {
        Card(
            onClick = onClick,
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(12.dp),
            colors = CardDefaults.cardColors(containerColor = SaliSurface),
            border = BorderStroke(1.dp, SaliStroke),
            elevation = CardDefaults.cardElevation(defaultElevation = 1.dp, pressedElevation = 5.dp)
        ) {
            Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f)) {
                AsyncImage(
                    model = item.backdropUrl.ifBlank { item.posterUrl },
                    contentDescription = item.title,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
                Box(
                    Modifier.fillMaxSize().background(
                        Brush.verticalGradient(
                            listOf(Color.Transparent, Color.Transparent, Color.Black.copy(alpha = 0.82f))
                        )
                    )
                )
                TypeBadge(item.type, Modifier.align(Alignment.TopStart).padding(10.dp))
                MediaMeta(item, Modifier.align(Alignment.TopEnd).padding(10.dp))
            }
        }
        Spacer(Modifier.height(7.dp))
        Text(
            text = item.title,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            fontSize = 12.sp,
            lineHeight = 15.sp,
            fontWeight = FontWeight.Bold,
            color = Color.White.copy(alpha = 0.94f)
        )
        item.year?.let {
            Text(it.toString(), color = SaliMuted, fontSize = 9.sp, modifier = Modifier.padding(top = 1.dp))
        }
    }
}

@Composable
fun PosterMediaCard(item: CatalogItem, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Column(modifier = modifier.width(104.dp)) {
        Card(
            onClick = onClick,
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(12.dp),
            colors = CardDefaults.cardColors(containerColor = SaliSurface),
            border = BorderStroke(1.dp, SaliStroke),
            elevation = CardDefaults.cardElevation(defaultElevation = 1.dp, pressedElevation = 5.dp)
        ) {
            Box(Modifier.fillMaxWidth().aspectRatio(2f / 3f).clip(RoundedCornerShape(12.dp))) {
                AsyncImage(
                    model = item.posterUrl.ifBlank { item.backdropUrl },
                    contentDescription = item.title,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
                Box(
                    Modifier.fillMaxSize().background(
                        Brush.verticalGradient(
                            listOf(Color.Transparent, Color.Transparent, Color.Black.copy(alpha = 0.88f))
                        )
                    )
                )
                TypeBadge(item.type, Modifier.align(Alignment.TopStart).padding(10.dp))
                MediaMeta(item, Modifier.align(Alignment.TopEnd).padding(10.dp))
            }
        }
        Spacer(Modifier.height(7.dp))
        Text(
            text = item.title,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            fontSize = 11.sp,
            lineHeight = 14.sp,
            fontWeight = FontWeight.SemiBold,
            color = Color.White.copy(alpha = 0.94f)
        )
        item.year?.let {
            Text(it.toString(), color = SaliMuted, fontSize = 9.sp, modifier = Modifier.padding(top = 1.dp))
        }
    }
}

@Composable
private fun TypeBadge(type: String, modifier: Modifier = Modifier) {
    Text(
        text = if (type == "tv") "DİZİ" else "FİLM",
        modifier = modifier
            .background(Color.Black.copy(alpha = 0.68f), RoundedCornerShape(50.dp))
            .padding(horizontal = 6.dp, vertical = 3.dp),
        color = Color.White.copy(alpha = 0.88f),
        fontSize = 7.sp,
        fontWeight = FontWeight.ExtraBold,
        letterSpacing = 1.sp
    )
}

@Composable
private fun MediaMeta(item: CatalogItem, modifier: Modifier = Modifier) {
    Row(
        modifier = modifier
            .background(Color.Black.copy(alpha = 0.72f), RoundedCornerShape(50.dp))
            .padding(horizontal = 6.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Icon(Icons.Default.Star, contentDescription = null, tint = SaliGreen, modifier = Modifier.width(10.dp))
        Text(item.rating.toString(), color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 8.sp)
    }
}

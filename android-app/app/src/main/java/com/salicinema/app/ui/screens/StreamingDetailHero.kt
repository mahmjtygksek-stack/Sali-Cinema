package com.salicinema.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.salicinema.app.data.MediaDetail
import com.salicinema.app.ui.theme.SaliMuted

@Composable
internal fun StreamingDetailHero(item: MediaDetail, isWatchlisted: Boolean, onToggleWatchlist: () -> Unit,
    onBack: () -> Unit, onPrimaryAction: () -> Unit) {
    Column {
        Box(Modifier.fillMaxWidth().aspectRatio(16f / 10f).background(Color(0xFF222222))) {
            AsyncImage(model = item.heroBackdropUrl.ifBlank { item.backdropUrl.ifBlank { item.posterUrl } },
                contentDescription = item.title, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
            IconButton(onClick = onBack, modifier = Modifier.padding(12.dp).background(Color(0xDD181818), CircleShape)) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, "Geri", tint = Color.White)
            }
        }
        Column(Modifier.padding(16.dp)) {
            Text(item.title, fontSize = 26.sp, fontWeight = FontWeight.Bold, color = Color.White)
            if(item.originalTitle.isNotBlank() && item.originalTitle != item.title)
                Text(item.originalTitle, fontSize = 12.sp, color = SaliMuted, modifier = Modifier.padding(top = 4.dp))
            Text(listOfNotNull(item.year?.toString(), item.certification.takeIf { it.isNotBlank() }, item.runtimeMinutes.takeIf { it > 0 }?.let { "$it dk" }).joinToString("  ·  "),
                fontSize = 13.sp, color = SaliMuted, modifier = Modifier.padding(vertical = 12.dp))
            Button(onClick = onPrimaryAction, shape = RoundedCornerShape(4.dp), modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Color.White, contentColor = Color.Black)) {
                Icon(Icons.Default.PlayArrow, null); Spacer(Modifier.width(8.dp)); Text(if(item.type == "tv") "Bölümler" else "Oynat", fontWeight = FontWeight.Bold)
            }
            Button(onClick = onToggleWatchlist, shape = RoundedCornerShape(4.dp), modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF292929), contentColor = Color.White)) {
                Icon(if(isWatchlisted) Icons.Default.Check else Icons.Default.Add, null); Spacer(Modifier.width(8.dp))
                Text(if(isWatchlisted) "Listemde" else "Listeme ekle")
            }
            if(item.overview.isNotBlank()) Text(item.overview, color = Color.White, fontSize = 14.sp, lineHeight = 21.sp, modifier = Modifier.padding(top = 12.dp))
            if(item.genres.isNotEmpty()) Text(item.genres.joinToString(" · "), color = SaliMuted, fontSize = 12.sp, modifier = Modifier.padding(top = 10.dp))
        }
    }
}

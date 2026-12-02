package com.salicinema.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.salicinema.app.data.EpisodeItem
import com.salicinema.app.data.MediaDetail
import com.salicinema.app.ui.LoadState
import com.salicinema.app.ui.MainViewModel
import com.salicinema.app.ui.theme.SaliBlue
import com.salicinema.app.ui.theme.SaliGreen
import com.salicinema.app.ui.theme.SaliMuted
import com.salicinema.app.ui.theme.SaliSurface
import com.salicinema.app.ui.theme.SaliViolet
import com.salicinema.app.ui.theme.SaliBlack
import com.salicinema.app.ui.theme.SaliStroke

@Composable
fun SeasonScreen(
    viewModel: MainViewModel,
    item: MediaDetail,
    seasonNumber: Int,
    onBack: () -> Unit,
    onEpisode: (EpisodeItem) -> Unit
) {
    val state by viewModel.season.collectAsState()
    LaunchedEffect(item.id, seasonNumber) { viewModel.loadSeason(item.id, seasonNumber) }

    when (val value = state) {
        LoadState.Idle, LoadState.Loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(color = Color.White, strokeWidth = 2.dp)
        }
        is LoadState.Failed -> ErrorState(value.message) { viewModel.loadSeason(item.id, seasonNumber) }
        is LoadState.Ready -> {
            val season = value.value
            LazyColumn(
                modifier = Modifier.fillMaxSize().background(SaliBlack),
                contentPadding = PaddingValues(bottom = 34.dp),
                verticalArrangement = Arrangement.spacedBy(18.dp)
            ) {
                item {
                    Box(Modifier.fillMaxWidth().height(410.dp)) {
                        AsyncImage(
                            model = item.heroBackdropUrl.ifBlank { item.backdropUrl },
                            contentDescription = null,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxSize()
                        )
                        Box(
                            Modifier.fillMaxSize().background(
                                Brush.verticalGradient(
                                    0f to Color.Black.copy(alpha = 0.24f),
                                    0.52f to Color.Transparent,
                                    1f to SaliBlack
                                )
                            )
                        )
                        IconButton(
                            onClick = onBack,
                            modifier = Modifier.statusBarsPadding().padding(16.dp).size(46.dp).background(Color.Black.copy(alpha = 0.58f), RoundedCornerShape(16.dp))
                        ) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Geri")
                        }
                        Column(Modifier.align(Alignment.BottomStart).padding(horizontal = 20.dp, vertical = 24.dp)) {
                            Text(
                                "S${season.number.toString().padStart(2, '0')}  •  ${season.episodes.size} BOLUM",
                                color = SaliGreen,
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 11.sp,
                                letterSpacing = 1.4.sp
                            )
                            Spacer(Modifier.height(7.dp))
                            Text(season.name, style = MaterialTheme.typography.headlineLarge, maxLines = 2)
                            Text(item.title, color = SaliMuted, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 3.dp))
                        }
                    }
                    Row(
                        Modifier.fillMaxWidth().padding(start = 18.dp, end = 18.dp, top = 8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(Modifier.size(9.dp).background(SaliGreen, CircleShape))
                        Spacer(Modifier.width(10.dp))
                        Text("Bolumler", style = MaterialTheme.typography.titleLarge)
                    }
                }
                items(season.episodes, key = { it.id }) { episode ->
                    EpisodeCard(episode, { onEpisode(episode) }, Modifier.padding(horizontal = 18.dp))
                }
            }
        }
    }
}

@Composable
private fun EpisodeCard(episode: EpisodeItem, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Card(
        onClick = onClick,
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(22.dp),
        colors = CardDefaults.cardColors(containerColor = SaliSurface),
        border = BorderStroke(1.dp, SaliStroke),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp)
    ) {
        Column {
            Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f)) {
                AsyncImage(
                    model = episode.stillUrl,
                    contentDescription = episode.name,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
                Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = 0.76f)))))
                Box(
                    Modifier.align(Alignment.Center).size(52.dp).background(SaliGreen.copy(alpha = 0.94f), CircleShape),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(Icons.Default.PlayArrow, contentDescription = null, tint = Color.Black)
                }
                Text(
                    "E${episode.number.toString().padStart(2, '0')}",
                    modifier = Modifier.align(Alignment.TopStart).padding(10.dp).background(Color.Black.copy(alpha = 0.62f), RoundedCornerShape(50.dp)).padding(horizontal = 9.dp, vertical = 5.dp),
                    color = Color.White,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.ExtraBold
                )
            }
            Column(Modifier.padding(14.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(episode.name, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                    episode.runtimeMinutes.takeIf { it > 0 }?.let { Text("${it} dk", color = SaliMuted, fontSize = 12.sp) }
                }
                if (episode.overview.isNotBlank()) {
                    Text(
                        episode.overview,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        color = Color.White.copy(alpha = 0.67f),
                        fontSize = 13.sp,
                        lineHeight = 18.sp,
                        modifier = Modifier.padding(top = 7.dp)
                    )
                }
                Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    episode.airDate.take(4).takeIf { it.isNotBlank() }?.let { Text(it, color = SaliMuted, fontSize = 11.sp) }
                    episode.rating.takeIf { it > 0 }?.let { Text("★ $it", color = SaliGreen, fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                }
            }
        }
    }
}

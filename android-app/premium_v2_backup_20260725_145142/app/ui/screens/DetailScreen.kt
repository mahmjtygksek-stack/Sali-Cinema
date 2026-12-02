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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Tv
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.salicinema.app.data.MediaDetail
import com.salicinema.app.data.SeasonItem
import com.salicinema.app.ui.LoadState
import com.salicinema.app.ui.MainViewModel
import com.salicinema.app.ui.components.LandscapeMediaCard
import com.salicinema.app.ui.theme.SaliBlue
import com.salicinema.app.ui.theme.SaliGreen
import com.salicinema.app.ui.theme.SaliMuted
import com.salicinema.app.ui.theme.SaliSurface
import com.salicinema.app.ui.theme.SaliBlack
import com.salicinema.app.ui.theme.SaliStroke
import com.salicinema.app.ui.theme.SaliViolet

@Composable
fun DetailScreen(
    viewModel: MainViewModel,
    type: String,
    id: Int,
    onBack: () -> Unit,
    onPlay: (MediaDetail) -> Unit,
    onSeason: (MediaDetail, SeasonItem) -> Unit,
    onOpenSimilar: (String, Int) -> Unit
) {
    val state by viewModel.detail.collectAsState()
    LaunchedEffect(type, id) { viewModel.loadDetail(type, id) }

    when (val value = state) {
        LoadState.Idle, LoadState.Loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(color = Color.White, strokeWidth = 2.dp)
        }
        is LoadState.Failed -> ErrorState(value.message) { viewModel.loadDetail(type, id) }
        is LoadState.Ready -> DetailContent(value.value, onBack, onPlay, onSeason, onOpenSimilar)
    }
}

@Composable
private fun DetailContent(
    item: MediaDetail,
    onBack: () -> Unit,
    onPlay: (MediaDetail) -> Unit,
    onSeason: (MediaDetail, SeasonItem) -> Unit,
    onOpenSimilar: (String, Int) -> Unit
) {
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 42.dp)) {
        item {
            Box(Modifier.fillMaxWidth().height(560.dp)) {
                AsyncImage(
                    model = item.heroBackdropUrl.ifBlank { item.backdropUrl },
                    contentDescription = item.title,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
                Box(
                    Modifier.fillMaxSize().background(
                        Brush.horizontalGradient(
                            0f to Color.Black.copy(alpha = 0.68f),
                            0.68f to Color.Black.copy(alpha = 0.08f),
                            1f to Color.Transparent
                        )
                    )
                )
                Box(
                    Modifier.fillMaxSize().background(
                        Brush.verticalGradient(
                            0f to Color.Black.copy(alpha = 0.18f),
                            0.54f to Color.Transparent,
                            0.82f to Color.Black.copy(alpha = 0.68f),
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
                Column(Modifier.align(Alignment.BottomStart).fillMaxWidth().padding(horizontal = 20.dp, vertical = 24.dp)) {
                    item.studios.firstOrNull { it.logoUrl.isNotBlank() }?.let { studio ->
                        AsyncImage(
                            model = studio.logoUrl,
                            contentDescription = studio.name,
                            contentScale = ContentScale.Fit,
                            modifier = Modifier.width(92.dp).height(30.dp)
                        )
                        Spacer(Modifier.height(12.dp))
                    }
                    Text(item.title, style = MaterialTheme.typography.displayLarge, maxLines = 3, overflow = TextOverflow.Ellipsis)
                    if (item.originalTitle.isNotBlank() && item.originalTitle != item.title) {
                        Text(item.originalTitle.uppercase(), color = SaliMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.5.sp)
                    }
                    Spacer(Modifier.height(13.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(7.dp), verticalAlignment = Alignment.CenterVertically) {
                        item.year?.let { MetaPill(it.toString()) }
                        item.certification.takeIf(String::isNotBlank)?.let { MetaPill(it) }
                        item.runtimeMinutes.takeIf { it > 0 }?.let { MetaPill("${it} dk") }
                        MetaPill("★ ${item.rating}", accent = true)
                    }
                    if (item.genres.isNotEmpty()) {
                        Spacer(Modifier.height(11.dp))
                        Text(item.genres.take(3).joinToString("  •  "), color = SaliGreen, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    }
                    Spacer(Modifier.height(12.dp))
                    Text(
                        item.overview,
                        maxLines = 4,
                        overflow = TextOverflow.Ellipsis,
                        color = Color.White.copy(alpha = 0.84f),
                        style = MaterialTheme.typography.bodyMedium
                    )
                    Spacer(Modifier.height(18.dp))
                    Button(
                        onClick = {
                            if (item.type == "tv" && item.seasons.isNotEmpty()) onSeason(item, item.seasons.first()) else onPlay(item)
                        },
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(50.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = SaliGreen, contentColor = Color.Black),
                        contentPadding = PaddingValues(vertical = 15.dp)
                    ) {
                        Icon(if (item.type == "tv") Icons.Default.Tv else Icons.Default.PlayArrow, contentDescription = null)
                        Spacer(Modifier.width(8.dp))
                        Text(if (item.type == "tv") "Bolumleri Gor" else "Oynat", fontWeight = FontWeight.ExtraBold)
                    }
                }
            }
        }

        if (item.type == "tv" && item.seasons.isNotEmpty()) {
            item {
                SectionTitle("Sezonlar", "${item.seasons.size} sezon")
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 18.dp, vertical = 3.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    items(item.seasons, key = { it.number }) { season -> SeasonCard(season) { onSeason(item, season) } }
                }
            }
        }

        if (item.cast.isNotEmpty()) {
            item {
                SectionTitle("Oyuncular", "${item.cast.size} kisi")
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 18.dp, vertical = 3.dp),
                    horizontalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    items(item.cast, key = { it.id }) { cast ->
                        Column(Modifier.width(102.dp)) {
                            AsyncImage(
                                model = cast.imageUrl,
                                contentDescription = cast.name,
                                contentScale = ContentScale.Crop,
                                modifier = Modifier.fillMaxWidth().aspectRatio(4f / 5f).clip(RoundedCornerShape(18.dp)).background(SaliSurface)
                            )
                            Text(cast.name, maxLines = 1, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.Bold, fontSize = 13.sp, modifier = Modifier.padding(top = 8.dp))
                            Text(cast.character, maxLines = 1, overflow = TextOverflow.Ellipsis, color = SaliMuted, fontSize = 11.sp)
                        }
                    }
                }
            }
        }

        if (item.similar.isNotEmpty()) {
            item {
                SectionTitle("Benzer Yapimlar", "")
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 18.dp, vertical = 3.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    items(item.similar, key = { "${it.type}-${it.id}" }) { similar ->
                        LandscapeMediaCard(similar, { onOpenSimilar(similar.type, similar.id) })
                    }
                }
            }
        }
    }
}

@Composable
private fun SectionTitle(title: String, suffix: String) {
    Row(
        Modifier.fillMaxWidth().padding(start = 18.dp, end = 18.dp, top = 28.dp, bottom = 11.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(Modifier.size(9.dp).background(SaliGreen, CircleShape))
        Spacer(Modifier.width(10.dp))
        Text(title, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        if (suffix.isNotBlank()) Text("  $suffix", color = SaliMuted, fontSize = 12.sp)
    }
}

@Composable
private fun SeasonCard(season: SeasonItem, onClick: () -> Unit) {
    Card(
        onClick = onClick,
        modifier = Modifier.width(150.dp),
        shape = RoundedCornerShape(20.dp),
        colors = CardDefaults.cardColors(containerColor = SaliSurface),
        border = BorderStroke(1.dp, SaliStroke),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp)
    ) {
        Box(Modifier.fillMaxWidth().aspectRatio(2f / 3f)) {
            AsyncImage(model = season.posterUrl, contentDescription = season.name, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
            Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color.Transparent, Color.Transparent, Color.Black.copy(alpha = 0.94f)))))
            Column(Modifier.align(Alignment.BottomStart).padding(11.dp)) {
                Text(season.name, fontWeight = FontWeight.ExtraBold, maxLines = 2)
                Text("${season.episodeCount} bolum", color = SaliMuted, fontSize = 11.sp)
            }
        }
    }
}

@Composable
private fun MetaPill(text: String, accent: Boolean = false) {
    Text(
        text = text,
        modifier = Modifier.background(
            if (accent) SaliGreen.copy(alpha = 0.18f) else Color.Black.copy(alpha = 0.52f),
            RoundedCornerShape(50.dp)
        ).padding(horizontal = 9.dp, vertical = 6.dp),
        color = if (accent) SaliGreen else Color.White.copy(alpha = 0.78f),
        fontSize = 11.sp,
        fontWeight = FontWeight.Bold
    )
}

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
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Star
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
import com.salicinema.app.ui.theme.SaliBlack
import com.salicinema.app.ui.theme.SaliGlass
import com.salicinema.app.ui.theme.SaliGreen
import com.salicinema.app.ui.theme.SaliMuted
import com.salicinema.app.ui.theme.SaliStroke
import com.salicinema.app.ui.theme.SaliSurface
import com.salicinema.app.ui.theme.SaliSurfaceRaised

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
        LoadState.Idle, LoadState.Loading -> Box(
            Modifier.fillMaxSize(),
            contentAlignment = Alignment.Center
        ) {
            CircularProgressIndicator(color = SaliGreen, strokeWidth = 2.dp)
        }

        is LoadState.Failed -> ErrorState(value.message) { viewModel.loadDetail(type, id) }
        is LoadState.Ready -> DetailContent(
            item = value.value,
            onBack = onBack,
            onPlay = onPlay,
            onSeason = onSeason,
            onOpenSimilar = onOpenSimilar
        )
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
    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    listOf(Color(0xFF100A1C), SaliBlack, SaliBlack)
                )
            ),
        contentPadding = PaddingValues(bottom = 46.dp)
    ) {
        item {
            PremiumDetailHero(
                item = item,
                onBack = onBack,
                onPrimaryAction = {
                    if (item.type == "tv" && item.seasons.isNotEmpty()) {
                        onSeason(item, item.seasons.first())
                    } else {
                        onPlay(item)
                    }
                }
            )
        }

        if (item.type == "tv" && item.seasons.isNotEmpty()) {
            item {
                SectionTitle("Sezonlar", "${item.seasons.size} sezon")
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 3.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    items(item.seasons, key = { it.number }) { season ->
                        SeasonCard(season) { onSeason(item, season) }
                    }
                }
            }
        }

        if (item.cast.isNotEmpty()) {
            item {
                SectionTitle("Oyuncular", "${item.cast.size} kişi")
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 3.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    items(item.cast, key = { it.id }) { cast ->
                        Column(Modifier.width(112.dp)) {
                            Card(
                                shape = RoundedCornerShape(24.dp),
                                colors = CardDefaults.cardColors(containerColor = SaliSurface),
                                border = BorderStroke(1.dp, SaliStroke)
                            ) {
                                AsyncImage(
                                    model = cast.imageUrl,
                                    contentDescription = cast.name,
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .aspectRatio(4f / 5f)
                                )
                            }
                            Text(
                                cast.name,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                fontWeight = FontWeight.Bold,
                                fontSize = 13.sp,
                                color = Color.White,
                                modifier = Modifier.padding(top = 9.dp)
                            )
                            Text(
                                cast.character,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                color = SaliMuted,
                                fontSize = 10.sp
                            )
                        }
                    }
                }
            }
        }

        if (item.similar.isNotEmpty()) {
            item {
                SectionTitle("Benzer Yapımlar", "")
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 3.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    items(item.similar, key = { "${it.type}-${it.id}" }) { similar ->
                        LandscapeMediaCard(
                            item = similar,
                            onClick = { onOpenSimilar(similar.type, similar.id) }
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun PremiumDetailHero(
    item: MediaDetail,
    onBack: () -> Unit,
    onPrimaryAction: () -> Unit
) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(700.dp)
    ) {
        AsyncImage(
            model = item.heroBackdropUrl.ifBlank { item.backdropUrl.ifBlank { item.posterUrl } },
            contentDescription = item.title,
            contentScale = ContentScale.Crop,
            modifier = Modifier
                .fillMaxWidth()
                .height(470.dp)
        )
        Box(
            Modifier
                .fillMaxWidth()
                .height(470.dp)
                .background(
                    Brush.verticalGradient(
                        0f to Color.Black.copy(alpha = 0.12f),
                        0.52f to Color.Transparent,
                        1f to Color(0xFF0D0914)
                    )
                )
        )

        IconButton(
            onClick = onBack,
            modifier = Modifier
                .statusBarsPadding()
                .padding(16.dp)
                .size(46.dp)
                .clip(RoundedCornerShape(16.dp))
                .background(SaliGlass)
        ) {
            Icon(
                Icons.AutoMirrored.Filled.ArrowBack,
                contentDescription = "Geri",
                tint = Color.White
            )
        }

        Card(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .padding(horizontal = 16.dp),
            shape = RoundedCornerShape(30.dp),
            colors = CardDefaults.cardColors(containerColor = SaliSurfaceRaised.copy(alpha = 0.98f)),
            border = BorderStroke(1.dp, Color.White.copy(alpha = 0.15f)),
            elevation = CardDefaults.cardElevation(defaultElevation = 0.dp)
        ) {
            Column(Modifier.padding(20.dp)) {
                item.studios.firstOrNull { it.logoUrl.isNotBlank() }?.let { studio ->
                    AsyncImage(
                        model = studio.logoUrl,
                        contentDescription = studio.name,
                        contentScale = ContentScale.Fit,
                        modifier = Modifier.width(92.dp).height(30.dp)
                    )
                    Spacer(Modifier.height(10.dp))
                }

                Text(
                    text = item.title,
                    style = MaterialTheme.typography.headlineLarge,
                    color = Color.White,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis
                )

                if (item.originalTitle.isNotBlank() && item.originalTitle != item.title) {
                    Text(
                        text = item.originalTitle,
                        color = SaliMuted,
                        fontSize = 11.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(top = 4.dp)
                    )
                }

                Spacer(Modifier.height(13.dp))
                LazyRow(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                    item.year?.let { year -> item { MetaPill(year.toString()) } }
                    item.certification.takeIf(String::isNotBlank)?.let { certification ->
                        item { MetaPill(certification) }
                    }
                    item.runtimeMinutes.takeIf { it > 0 }?.let { runtime ->
                        item { MetaPill("$runtime dk") }
                    }
                    if (item.rating > 0.0) item { RatingPill(item.rating) }
                }

                if (item.genres.isNotEmpty()) {
                    Text(
                        text = item.genres.take(3).joinToString("  •  "),
                        color = Color(0xFFD9CCFF),
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(top = 12.dp)
                    )
                }

                if (item.overview.isNotBlank()) {
                    Text(
                        text = item.overview,
                        maxLines = 4,
                        overflow = TextOverflow.Ellipsis,
                        color = Color.White.copy(alpha = 0.74f),
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = Modifier.padding(top = 12.dp)
                    )
                }

                Spacer(Modifier.height(18.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Button(
                        onClick = onPrimaryAction,
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(17.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = SaliGreen,
                            contentColor = Color.White
                        ),
                        contentPadding = PaddingValues(vertical = 14.dp)
                    ) {
                        Icon(
                            if (item.type == "tv") Icons.Default.Tv else Icons.Default.PlayArrow,
                            contentDescription = null
                        )
                        Spacer(Modifier.width(7.dp))
                        Text(
                            if (item.type == "tv") "Bölümler" else "Oynat",
                            fontWeight = FontWeight.ExtraBold
                        )
                    }
                    ActionSquare(Icons.Default.Add, "Listeme ekle")
                    ActionSquare(Icons.Default.Share, "Paylaş")
                }
            }
        }
    }
}

@Composable
private fun ActionSquare(icon: androidx.compose.ui.graphics.vector.ImageVector, description: String) {
    IconButton(
        onClick = {},
        modifier = Modifier
            .size(50.dp)
            .clip(RoundedCornerShape(17.dp))
            .background(SaliGlass)
    ) {
        Icon(icon, contentDescription = description, tint = Color.White)
    }
}

@Composable
private fun SectionTitle(title: String, suffix: String) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(start = 17.dp, end = 17.dp, top = 30.dp, bottom = 12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            Modifier
                .size(8.dp)
                .background(SaliGreen, CircleShape)
        )
        Spacer(Modifier.width(10.dp))
        Text(
            title,
            style = MaterialTheme.typography.titleLarge,
            fontWeight = FontWeight.Bold,
            color = Color.White
        )
        if (suffix.isNotBlank()) {
            Text("  $suffix", color = SaliMuted, fontSize = 11.sp)
        }
    }
}

@Composable
private fun SeasonCard(season: SeasonItem, onClick: () -> Unit) {
    Card(
        onClick = onClick,
        modifier = Modifier.width(160.dp),
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = SaliSurface),
        border = BorderStroke(1.dp, SaliStroke),
        elevation = CardDefaults.cardElevation(defaultElevation = 0.dp, pressedElevation = 8.dp)
    ) {
        Box(Modifier.fillMaxWidth().aspectRatio(2f / 3f)) {
            AsyncImage(
                model = season.posterUrl,
                contentDescription = season.name,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize()
            )
            Box(
                Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            0f to Color.Transparent,
                            0.56f to Color.Transparent,
                            1f to Color.Black.copy(alpha = 0.94f)
                        )
                    )
            )
            Column(Modifier.align(Alignment.BottomStart).padding(13.dp)) {
                Text(
                    season.name,
                    fontWeight = FontWeight.ExtraBold,
                    maxLines = 2,
                    color = Color.White
                )
                Text("${season.episodeCount} bölüm", color = SaliMuted, fontSize = 10.sp)
            }
        }
    }
}

@Composable
private fun MetaPill(text: String) {
    Text(
        text = text,
        modifier = Modifier
            .background(Color.White.copy(alpha = 0.08f), RoundedCornerShape(50.dp))
            .padding(horizontal = 10.dp, vertical = 6.dp),
        color = Color.White.copy(alpha = 0.82f),
        fontSize = 10.sp,
        fontWeight = FontWeight.Bold
    )
}

@Composable
private fun RatingPill(rating: Double) {
    Row(
        modifier = Modifier
            .background(SaliGreen.copy(alpha = 0.22f), RoundedCornerShape(50.dp))
            .padding(horizontal = 10.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Icon(
            Icons.Default.Star,
            contentDescription = null,
            tint = Color(0xFFDCCFFF),
            modifier = Modifier.size(13.dp)
        )
        Text(
            String.format("%.1f", rating),
            color = Color(0xFFDCCFFF),
            fontSize = 10.sp,
            fontWeight = FontWeight.ExtraBold
        )
    }
}

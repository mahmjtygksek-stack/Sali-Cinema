package com.salicinema.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Sort
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.salicinema.app.data.ContinueWatchingItem
import com.salicinema.app.data.EpisodeItem
import com.salicinema.app.data.MediaDetail
import com.salicinema.app.data.WatchedEpisode
import com.salicinema.app.ui.LoadState
import com.salicinema.app.ui.MainViewModel
import com.salicinema.app.ui.components.SeasonLoadingSkeleton
import com.salicinema.app.ui.theme.SaliBlack
import com.salicinema.app.ui.theme.SaliGreen
import com.salicinema.app.ui.theme.SaliMuted
import com.salicinema.app.ui.theme.SaliStroke

@Composable
fun SeasonScreen(
    viewModel: MainViewModel,
    item: MediaDetail,
    seasonNumber: Int,
    onBack: () -> Unit,
    onEpisode: (EpisodeItem) -> Unit,
    onSeasonChange: (Int) -> Unit = {}
) {
    val state by viewModel.season.collectAsState()
    val continueWatching by viewModel.continueWatching.collectAsState()
    val watchedEpisodes by viewModel.watchedEpisodes.collectAsState()
    val listState = rememberLazyListState()
    var newestFirst by rememberSaveable(seasonNumber) { mutableStateOf(false) }
    var sortMenuOpen by rememberSaveable { mutableStateOf(false) }

    LaunchedEffect(item.id, seasonNumber) {
        viewModel.loadSeason(item.id, seasonNumber)
    }

    when (val value = state) {
        LoadState.Idle, LoadState.Loading -> SeasonLoadingSkeleton()

        is LoadState.Failed -> ErrorState(value.message) {
            viewModel.loadSeason(item.id, seasonNumber)
        }

        is LoadState.Ready -> {
            val season = value.value
            val episodes = if (newestFirst) {
                season.episodes.sortedByDescending { it.number }
            } else {
                season.episodes.sortedBy { it.number }
            }
            val seasonWatched = watchedEpisodes.filter {
                it.tmdbId == item.id && it.seasonNumber == seasonNumber
            }
            val seasonContinue = continueWatching.firstOrNull {
                it.tmdbId == item.id && it.seasonNumber == seasonNumber && it.episodeNumber != null
            }
            val totalMinutes = season.episodes.sumOf { it.runtimeMinutes.coerceAtLeast(0) }

            LazyColumn(
                state = listState,
                modifier = Modifier
                    .fillMaxSize()
                    .background(SaliBlack),
                contentPadding = PaddingValues(bottom = 36.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                item {
                    SeasonHero(
                        item = item,
                        seasonNumber = season.number,
                        seasonName = season.name,
                        episodeCount = season.episodes.size,
                        totalMinutes = totalMinutes,
                        onBack = onBack
                    )

                    EpisodeEditorialHeader(
                        selectedSeason = seasonNumber,
                        seasons = item.seasons.map { it.number }.filter { it > 0 }.distinct(),
                        newestFirst = newestFirst,
                        menuOpen = sortMenuOpen,
                        watchedCount = seasonWatched.size,
                        episodeCount = season.episodes.size,
                        continueItem = seasonContinue,
                        onMenuOpen = { sortMenuOpen = true },
                        onMenuDismiss = { sortMenuOpen = false },
                        onSortChange = {
                            newestFirst = it
                            sortMenuOpen = false
                        },
                        onSeasonChange = onSeasonChange
                    )
                }

                items(episodes, key = { it.id.takeIf { id -> id > 0 } ?: it.number }) { episode ->
                    val progressItem = continueWatching.firstOrNull {
                        it.tmdbId == item.id &&
                            it.seasonNumber == seasonNumber &&
                            it.episodeNumber == episode.number
                    }
                    val watched = watchedEpisodes.any {
                        it.tmdbId == item.id &&
                            it.seasonNumber == seasonNumber &&
                            it.episodeNumber == episode.number
                    }
                    EditorialEpisodeCard(
                        episode = episode,
                        fallbackUrl = item.heroBackdropUrl.ifBlank {
                            item.backdropUrl.ifBlank { item.posterUrl }
                        },
                        progressItem = progressItem,
                        watched = watched,
                        onClick = { onEpisode(episode) },
                        modifier = Modifier.padding(horizontal = 18.dp)
                    )
                }
            }
        }
    }
}

@Composable
private fun SeasonHero(
    item: MediaDetail,
    seasonNumber: Int,
    seasonName: String,
    episodeCount: Int,
    totalMinutes: Int,
    onBack: () -> Unit
) {
    val imageUrl = item.heroBackdropUrl.ifBlank { item.backdropUrl.ifBlank { item.posterUrl } }
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(300.dp)
            .background(
                Brush.linearGradient(
                    listOf(Color(0xFF2A154A), Color(0xFF0A0710), SaliBlack)
                )
            )
    ) {
        if (imageUrl.isNotBlank()) {
            AsyncImage(
                model = imageUrl,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize()
            )
        }

        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(
                    Brush.verticalGradient(
                        0f to Color.Black.copy(alpha = 0.28f),
                        0.42f to Color.Transparent,
                        1f to SaliBlack
                    )
                )
        )

        IconButton(
            onClick = onBack,
            modifier = Modifier
                .statusBarsPadding()
                .padding(16.dp)
                .size(46.dp)
                .background(Color.Black.copy(alpha = 0.62f), RoundedCornerShape(16.dp))
        ) {
            Icon(
                imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                contentDescription = "Geri",
                tint = Color.White
            )
        }

        Column(
            modifier = Modifier
                .align(Alignment.BottomStart)
                .padding(horizontal = 20.dp, vertical = 22.dp)
        ) {
            Text(
                text = "S${seasonNumber.toString().padStart(2, '0')}  •  $episodeCount BÖLÜM" +
                    if (totalMinutes > 0) "  •  ${formatMinutes(totalMinutes)}" else "",
                color = SaliGreen,
                fontWeight = FontWeight.ExtraBold,
                fontSize = 10.5.sp,
                letterSpacing = 1.2.sp
            )
            Spacer(Modifier.height(6.dp))
            Text(
                text = seasonName,
                style = MaterialTheme.typography.headlineLarge,
                maxLines = 2
            )
            Text(
                text = item.title,
                color = SaliMuted,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.padding(top = 3.dp)
            )
        }
    }
}

@Composable
private fun EpisodeEditorialHeader(
    selectedSeason: Int,
    seasons: List<Int>,
    newestFirst: Boolean,
    menuOpen: Boolean,
    watchedCount: Int,
    episodeCount: Int,
    continueItem: ContinueWatchingItem?,
    onMenuOpen: () -> Unit,
    onMenuDismiss: () -> Unit,
    onSortChange: (Boolean) -> Unit,
    onSeasonChange: (Int) -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 14.dp, bottom = 7.dp)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 18.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "SEZON",
                    color = SaliGreen,
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.ExtraBold,
                    letterSpacing = 3.sp
                )
                Text(
                    text = "Bölümler",
                    color = Color.White,
                    fontFamily = FontFamily.Serif,
                    fontSize = 36.sp,
                    lineHeight = 40.sp
                )
                Text(
                    text = when {
                        continueItem != null -> "Sıradaki: Bölüm ${continueItem.episodeNumber} • kaldığın yer hazır"
                        watchedCount > 0 -> "$watchedCount / $episodeCount bölüm izlendi"
                        else -> "$episodeCount bölüm • izlemeye hazır"
                    },
                    color = if (continueItem != null) Color(0xFFD8C8FF) else SaliMuted,
                    fontSize = 11.sp,
                    modifier = Modifier.padding(top = 4.dp)
                )
            }

            Box {
                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(16.dp))
                        .background(Color(0xFF171521))
                        .border(1.dp, SaliStroke, RoundedCornerShape(16.dp))
                        .clickable(onClick = onMenuOpen)
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = Icons.Default.Sort,
                        contentDescription = null,
                        tint = SaliMuted,
                        modifier = Modifier.size(17.dp)
                    )
                    Spacer(Modifier.width(6.dp))
                    Text(
                        text = if (newestFirst) "Yeni" else "Eski",
                        color = Color.White,
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                    Icon(
                        imageVector = Icons.Default.KeyboardArrowDown,
                        contentDescription = null,
                        tint = SaliMuted,
                        modifier = Modifier.size(17.dp)
                    )
                }

                DropdownMenu(
                    expanded = menuOpen,
                    onDismissRequest = onMenuDismiss,
                    modifier = Modifier.background(Color(0xFF191622))
                ) {
                    DropdownMenuItem(
                        text = { Text("Eskiden yeniye") },
                        onClick = { onSortChange(false) }
                    )
                    DropdownMenuItem(
                        text = { Text("Yeniden eskiye") },
                        onClick = { onSortChange(true) }
                    )
                }
            }
        }

        val visibleSeasons = if (seasons.isEmpty()) listOf(selectedSeason) else seasons
        LazyRow(
            modifier = Modifier.padding(top = 20.dp),
            contentPadding = PaddingValues(horizontal = 18.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            items(visibleSeasons, key = { it }) { number ->
                val selected = number == selectedSeason
                Box(
                    modifier = Modifier
                        .height(46.dp)
                        .width(72.dp)
                        .clip(RoundedCornerShape(23.dp))
                        .background(
                            if (selected) {
                                Brush.horizontalGradient(
                                    listOf(Color(0xFF8A5CFF), Color(0xFFB14BFF))
                                )
                            } else {
                                Brush.horizontalGradient(
                                    listOf(Color(0xFF111019), Color(0xFF111019))
                                )
                            }
                        )
                        .border(
                            1.dp,
                            if (selected) SaliGreen else Color.White.copy(alpha = 0.16f),
                            RoundedCornerShape(23.dp)
                        )
                        .clickable { if (!selected) onSeasonChange(number) },
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = "S$number",
                        color = if (selected) Color.White else SaliMuted,
                        fontWeight = FontWeight.Bold,
                        fontSize = 14.sp
                    )
                }
            }
        }
    }
}

@Composable
private fun EditorialEpisodeCard(
    episode: EpisodeItem,
    fallbackUrl: String,
    progressItem: ContinueWatchingItem?,
    watched: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val progress = when {
        watched -> 1f
        progressItem != null && progressItem.durationMs > 0L ->
            (progressItem.progressMs.toFloat() / progressItem.durationMs.toFloat()).coerceIn(0f, 1f)
        else -> 0f
    }
    val active = progressItem != null && !watched
    val imageUrl = episode.stillUrl.ifBlank { fallbackUrl }

    Card(
        onClick = onClick,
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = 144.dp),
        shape = RoundedCornerShape(22.dp),
        colors = CardDefaults.cardColors(
            containerColor = if (active) Color(0xFF171025) else Color(0xFF101018)
        ),
        border = BorderStroke(
            if (active) 1.5.dp else 1.dp,
            if (active) SaliGreen.copy(alpha = 0.78f) else Color.White.copy(alpha = 0.12f)
        ),
        elevation = CardDefaults.cardElevation(defaultElevation = 0.dp, pressedElevation = 5.dp)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(11.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                modifier = Modifier
                    .width(116.dp)
                    .height(98.dp)
                    .clip(RoundedCornerShape(15.dp))
                    .background(
                        Brush.linearGradient(
                            listOf(Color(0xFF35175A), Color(0xFF16101F), Color(0xFF08070B))
                        )
                    )
            ) {
                if (imageUrl.isNotBlank()) {
                    AsyncImage(
                        model = imageUrl,
                        contentDescription = episode.name,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                }
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(
                            Brush.verticalGradient(
                                listOf(Color.Transparent, Color.Black.copy(alpha = 0.46f))
                            )
                        )
                )
                Text(
                    text = episode.number.toString().padStart(2, '0'),
                    color = Color.White,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.ExtraBold,
                    modifier = Modifier
                        .align(Alignment.BottomStart)
                        .padding(9.dp)
                        .background(Color.Black.copy(alpha = 0.58f), RoundedCornerShape(8.dp))
                        .padding(horizontal = 7.dp, vertical = 4.dp)
                )
            }

            Spacer(Modifier.width(13.dp))

            Column(modifier = Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = episode.number.toString().padStart(2, '0'),
                        color = SaliGreen,
                        fontSize = 17.sp,
                        fontWeight = FontWeight.ExtraBold
                    )
                    Spacer(Modifier.width(8.dp))
                    Box(
                        modifier = Modifier
                            .width(1.dp)
                            .height(18.dp)
                            .background(Color.White.copy(alpha = 0.18f))
                    )
                    Spacer(Modifier.width(9.dp))
                    Text(
                        text = episode.name.ifBlank { "Bölüm ${episode.number}" },
                        color = Color.White,
                        fontSize = 14.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                }

                if (episode.overview.isNotBlank()) {
                    Text(
                        text = episode.overview,
                        color = Color.White.copy(alpha = 0.62f),
                        fontSize = 11.sp,
                        lineHeight = 15.sp,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(top = 7.dp)
                    )
                }

                Row(
                    modifier = Modifier.padding(top = 7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    episode.rating.takeIf { it > 0.0 }?.let {
                        Text(
                            text = "★ ${String.format("%.1f", it)}",
                            color = SaliGreen,
                            fontSize = 10.5.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                    episode.runtimeMinutes.takeIf { it > 0 }?.let {
                        Text("$it dk", color = SaliMuted, fontSize = 10.5.sp)
                    }
                    episode.airDate.takeIf { it.isNotBlank() }?.let {
                        Text(
                            text = it,
                            color = SaliMuted.copy(alpha = 0.82f),
                            fontSize = 10.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }

                Spacer(Modifier.height(8.dp))
                LinearProgressIndicator(
                    progress = { progress },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(3.dp)
                        .clip(CircleShape),
                    color = if (watched) Color(0xFFC4B5FD) else SaliGreen,
                    trackColor = Color.White.copy(alpha = 0.10f),
                    drawStopIndicator = {}
                )
                Text(
                    text = when {
                        watched -> "İzlendi"
                        active -> "Devam et • %${(progress * 100).toInt()}"
                        else -> "İzlenmedi"
                    },
                    color = when {
                        watched -> Color(0xFFC4B5FD)
                        active -> SaliGreen
                        else -> SaliMuted
                    },
                    fontSize = 10.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.padding(top = 5.dp)
                )
            }

            Spacer(Modifier.width(8.dp))

            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Box(
                    modifier = Modifier
                        .size(43.dp)
                        .clip(CircleShape)
                        .background(if (active) SaliGreen else Color(0xFF171421))
                        .border(
                            1.dp,
                            if (active) SaliGreen else SaliGreen.copy(alpha = 0.68f),
                            CircleShape
                        ),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = if (watched) Icons.Default.CheckCircle else Icons.Default.PlayArrow,
                        contentDescription = if (watched) "İzlendi" else "Oynat",
                        tint = Color.White,
                        modifier = Modifier.size(if (watched) 21.dp else 24.dp)
                    )
                }
                Icon(
                    imageVector = Icons.Default.MoreVert,
                    contentDescription = "Diğer seçenekler",
                    tint = SaliMuted.copy(alpha = 0.72f),
                    modifier = Modifier
                        .padding(top = 7.dp)
                        .size(17.dp)
                )
            }
        }
    }
}

private fun formatMinutes(total: Int): String {
    if (total <= 0) return ""
    val hours = total / 60
    val minutes = total % 60
    return when {
        hours <= 0 -> "$minutes dk"
        minutes == 0 -> "$hours sa"
        else -> "$hours sa $minutes dk"
    }
}

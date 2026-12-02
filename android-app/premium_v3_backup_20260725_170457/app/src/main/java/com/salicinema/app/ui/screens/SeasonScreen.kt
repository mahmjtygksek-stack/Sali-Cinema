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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Sort
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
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
import com.salicinema.app.data.EpisodeItem
import com.salicinema.app.data.MediaDetail
import com.salicinema.app.ui.LoadState
import com.salicinema.app.ui.MainViewModel
import com.salicinema.app.ui.theme.SaliBlack
import com.salicinema.app.ui.theme.SaliGreen
import com.salicinema.app.ui.theme.SaliMuted
import com.salicinema.app.ui.theme.SaliStroke
import com.salicinema.app.ui.theme.SaliSurface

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
    var newestFirst by rememberSaveable(seasonNumber) { mutableStateOf(false) }
    var sortMenuOpen by rememberSaveable { mutableStateOf(false) }

    LaunchedEffect(item.id, seasonNumber) {
        viewModel.loadSeason(item.id, seasonNumber)
    }

    when (val value = state) {
        LoadState.Idle, LoadState.Loading -> Box(
            modifier = Modifier.fillMaxSize(),
            contentAlignment = Alignment.Center
        ) {
            CircularProgressIndicator(color = SaliGreen, strokeWidth = 2.dp)
        }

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

            LazyColumn(
                modifier = Modifier
                    .fillMaxSize()
                    .background(SaliBlack),
                contentPadding = PaddingValues(bottom = 34.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                item {
                    SeasonHero(
                        item = item,
                        seasonNumber = season.number,
                        seasonName = season.name,
                        episodeCount = season.episodes.size,
                        onBack = onBack
                    )

                    EpisodeEditorialHeader(
                        selectedSeason = seasonNumber,
                        seasons = item.seasons.map { it.number }.filter { it > 0 }.distinct(),
                        newestFirst = newestFirst,
                        menuOpen = sortMenuOpen,
                        onMenuOpen = { sortMenuOpen = true },
                        onMenuDismiss = { sortMenuOpen = false },
                        onSortChange = {
                            newestFirst = it
                            sortMenuOpen = false
                        },
                        onSeasonChange = onSeasonChange
                    )
                }

                items(episodes, key = { it.id }) { episode ->
                    EditorialEpisodeCard(
                        episode = episode,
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
    onBack: () -> Unit
) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(410.dp)
    ) {
        AsyncImage(
            model = item.heroBackdropUrl.ifBlank { item.backdropUrl },
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxSize()
        )

        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(
                    Brush.verticalGradient(
                        0f to Color.Black.copy(alpha = 0.24f),
                        0.52f to Color.Transparent,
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
                .background(Color.Black.copy(alpha = 0.60f), RoundedCornerShape(16.dp))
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
                .padding(horizontal = 20.dp, vertical = 24.dp)
        ) {
            Text(
                text = "S${seasonNumber.toString().padStart(2, '0')}  •  $episodeCount BÖLÜM",
                color = SaliGreen,
                fontWeight = FontWeight.ExtraBold,
                fontSize = 11.sp,
                letterSpacing = 1.4.sp
            )
            Spacer(Modifier.height(7.dp))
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
    onMenuOpen: () -> Unit,
    onMenuDismiss: () -> Unit,
    onSortChange: (Boolean) -> Unit,
    onSeasonChange: (Int) -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 16.dp, bottom = 6.dp)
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
                    fontSize = 10.sp,
                    fontWeight = FontWeight.ExtraBold,
                    letterSpacing = 3.2.sp
                )
                Text(
                    text = "Bölümler",
                    color = Color.White,
                    fontFamily = FontFamily.Serif,
                    fontSize = 38.sp,
                    lineHeight = 42.sp,
                    fontWeight = FontWeight.Normal
                )
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.padding(top = 8.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .width(44.dp)
                            .height(3.dp)
                            .clip(CircleShape)
                            .background(SaliGreen)
                    )
                    Spacer(Modifier.width(7.dp))
                    Box(
                        modifier = Modifier
                            .size(4.dp)
                            .background(SaliGreen.copy(alpha = 0.85f), CircleShape)
                    )
                }
            }

            Box {
                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(16.dp))
                        .background(Color(0xFF171521))
                        .border(
                            width = 1.dp,
                            color = SaliStroke,
                            shape = RoundedCornerShape(16.dp)
                        )
                        .clickable(onClick = onMenuOpen)
                        .padding(horizontal = 13.dp, vertical = 11.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = Icons.Default.Sort,
                        contentDescription = null,
                        tint = SaliMuted,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(Modifier.width(7.dp))
                    Text(
                        text = if (newestFirst) "Yeniden eskiye" else "Eskiden yeniye",
                        color = Color.White,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                    Spacer(Modifier.width(5.dp))
                    Icon(
                        imageVector = Icons.Default.KeyboardArrowDown,
                        contentDescription = null,
                        tint = SaliMuted,
                        modifier = Modifier.size(18.dp)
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
            modifier = Modifier.padding(top = 24.dp),
            contentPadding = PaddingValues(horizontal = 18.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            items(visibleSeasons, key = { it }) { number ->
                val selected = number == selectedSeason
                Box(
                    modifier = Modifier
                        .height(48.dp)
                        .width(74.dp)
                        .clip(RoundedCornerShape(24.dp))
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
                            width = 1.dp,
                            color = if (selected) {
                                SaliGreen
                            } else {
                                Color.White.copy(alpha = 0.16f)
                            },
                            shape = RoundedCornerShape(24.dp)
                        )
                        .clickable {
                            if (!selected) onSeasonChange(number)
                        },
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
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Card(
        onClick = onClick,
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = 126.dp),
        shape = RoundedCornerShape(20.dp),
        colors = CardDefaults.cardColors(containerColor = Color(0xFF101018)),
        border = BorderStroke(1.dp, Color.White.copy(alpha = 0.12f)),
        elevation = CardDefaults.cardElevation(defaultElevation = 0.dp, pressedElevation = 4.dp)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(11.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                modifier = Modifier
                    .width(112.dp)
                    .height(86.dp)
                    .clip(RoundedCornerShape(14.dp))
            ) {
                AsyncImage(
                    model = episode.stillUrl,
                    contentDescription = episode.name,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(
                            Brush.verticalGradient(
                                listOf(
                                    Color.Transparent,
                                    Color.Black.copy(alpha = 0.42f)
                                )
                            )
                        )
                )
            }

            Spacer(Modifier.width(13.dp))

            Column(
                modifier = Modifier.weight(1f)
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = episode.number.toString().padStart(2, '0'),
                        color = SaliGreen,
                        fontSize = 17.sp,
                        fontWeight = FontWeight.ExtraBold
                    )
                    Spacer(Modifier.width(9.dp))
                    Box(
                        modifier = Modifier
                            .width(1.dp)
                            .height(18.dp)
                            .background(Color.White.copy(alpha = 0.18f))
                    )
                    Spacer(Modifier.width(10.dp))
                    Text(
                        text = episode.name,
                        color = Color.White,
                        fontSize = 15.sp,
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
                        fontSize = 11.5.sp,
                        lineHeight = 16.sp,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(top = 8.dp)
                    )
                }

                Row(
                    modifier = Modifier.padding(top = 7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(9.dp)
                ) {
                    episode.rating.takeIf { it > 0.0 }?.let {
                        Text(
                            text = "★ ${String.format("%.1f", it)}",
                            color = SaliGreen,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                    episode.runtimeMinutes.takeIf { it > 0 }?.let {
                        Text(
                            text = "$it dk",
                            color = SaliMuted,
                            fontSize = 11.sp
                        )
                    }
                    episode.airDate.takeIf { it.isNotBlank() }?.let {
                        Text(
                            text = it,
                            color = SaliMuted.copy(alpha = 0.80f),
                            fontSize = 10.5.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }

            Spacer(Modifier.width(8.dp))

            Box(
                modifier = Modifier
                    .size(44.dp)
                    .clip(CircleShape)
                    .background(Color(0xFF171421))
                    .border(1.dp, SaliGreen.copy(alpha = 0.75f), CircleShape),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = Icons.Default.PlayArrow,
                    contentDescription = "Bölümü oynat",
                    tint = Color.White,
                    modifier = Modifier.size(23.dp)
                )
            }

            Icon(
                imageVector = Icons.Default.MoreVert,
                contentDescription = null,
                tint = SaliMuted.copy(alpha = 0.75f),
                modifier = Modifier
                    .padding(start = 3.dp)
                    .size(18.dp)
            )
        }
    }
}

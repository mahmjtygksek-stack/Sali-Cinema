package com.salicinema.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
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
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.outlined.NotificationsNone
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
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
import com.salicinema.app.data.CatalogItem
import com.salicinema.app.data.CatalogRow
import com.salicinema.app.data.ContinueWatchingItem
import com.salicinema.app.ui.LoadState
import com.salicinema.app.ui.MainViewModel
import com.salicinema.app.ui.components.LandscapeMediaCard
import com.salicinema.app.ui.components.PosterMediaCard
import com.salicinema.app.ui.theme.SaliGreen
import com.salicinema.app.ui.theme.SaliStroke

@Composable
fun HomeScreen(
    viewModel: MainViewModel,
    onOpen: (CatalogItem) -> Unit,
    onResume: (ContinueWatchingItem) -> Unit
) {
    val state by viewModel.home.collectAsState()
    val continueWatching by viewModel.continueWatching.collectAsState()

    LaunchedEffect(Unit) {
        if (state is LoadState.Idle) viewModel.loadHome()
    }

    when (val value = state) {
        LoadState.Idle, LoadState.Loading -> Box(
            modifier = Modifier.fillMaxSize(),
            contentAlignment = Alignment.Center
        ) {
            CircularProgressIndicator(color = SaliGreen, strokeWidth = 2.dp)
        }

        is LoadState.Failed -> ErrorState(value.message, viewModel::loadHome)
        is LoadState.Ready -> {
            val home = value.value
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(bottom = 24.dp)
            ) {
                home.hero?.let { hero -> item { NoirHero(hero, onOpen) } }
                if (continueWatching.isNotEmpty()) {
                    item {
                        ContinueWatchingShelf(
                            items = continueWatching,
                            onResume = onResume,
                            onRemove = viewModel::removeContinueWatching
                        )
                    }
                }
                items(home.rows, key = { it.id }) { row -> NoirShelf(row, onOpen) }
            }
        }
    }
}

@Composable
private fun ContinueWatchingShelf(
    items: List<ContinueWatchingItem>,
    onResume: (ContinueWatchingItem) -> Unit,
    onRemove: (String) -> Unit
) {
    ShelfHeader(title = "İzlemeye Devam Et")
    LazyRow(
        contentPadding = PaddingValues(horizontal = 18.dp, vertical = 3.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        items(items, key = { it.mediaKey }) { saved ->
            ContinueWatchingCard(
                item = saved,
                onClick = { onResume(saved) },
                onRemove = { onRemove(saved.mediaKey) }
            )
        }
    }
}

@Composable
private fun ContinueWatchingCard(
    item: ContinueWatchingItem,
    onClick: () -> Unit,
    onRemove: () -> Unit
) {
    val progress = if (item.durationMs > 0L) {
        (item.progressMs.toFloat() / item.durationMs.toFloat()).coerceIn(0f, 1f)
    } else {
        0f
    }

    Card(
        onClick = onClick,
        modifier = Modifier.width(142.dp),
        shape = RoundedCornerShape(12.dp),
        colors = CardDefaults.cardColors(containerColor = Color(0xFF101318)),
        border = BorderStroke(1.dp, SaliStroke),
        elevation = CardDefaults.cardElevation(defaultElevation = 0.dp, pressedElevation = 3.dp)
    ) {
        Column {
            Box(Modifier.fillMaxWidth().height(96.dp)) {
                AsyncImage(
                    model = item.backdropUrl.ifBlank { item.posterUrl },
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
                IconButton(
                    onClick = onRemove,
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(5.dp)
                        .size(25.dp)
                        .background(Color.Black.copy(alpha = 0.62f), CircleShape)
                ) {
                    Icon(
                        Icons.Default.Close,
                        contentDescription = "Listeden kaldır",
                        tint = Color.White,
                        modifier = Modifier.size(14.dp)
                    )
                }
                Column(
                    modifier = Modifier
                        .align(Alignment.BottomStart)
                        .fillMaxWidth()
                        .padding(horizontal = 9.dp, vertical = 7.dp)
                ) {
                    Text(
                        item.title,
                        color = Color.White,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    val episodeText = item.episodeNumber?.let {
                        "S${item.seasonNumber?.toString()?.padStart(2, '0') ?: "--"} • B${it.toString().padStart(2, '0')}"
                    }
                    Text(
                        listOfNotNull(episodeText, item.episodeName.takeIf(String::isNotBlank))
                            .joinToString(" • ")
                            .ifBlank { item.year?.toString().orEmpty() },
                        color = Color.White.copy(alpha = 0.62f),
                        fontSize = 8.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
            LinearProgressIndicator(
                progress = { progress },
                modifier = Modifier.fillMaxWidth().height(3.dp),
                color = SaliGreen,
                trackColor = Color.White.copy(alpha = 0.12f),
                drawStopIndicator = {}
            )
        }
    }
}

@Composable
private fun NoirShelf(row: CatalogRow, onOpen: (CatalogItem) -> Unit) {
    Column(Modifier.padding(bottom = 4.dp)) {
        ShelfHeader(title = row.title)
        LazyRow(
            contentPadding = PaddingValues(horizontal = 18.dp, vertical = 3.dp),
            horizontalArrangement = Arrangement.spacedBy(9.dp)
        ) {
            items(row.items, key = { "${it.type}-${it.id}" }) { item ->
                if (row.layout == "poster") {
                    PosterMediaCard(item = item, onClick = { onOpen(item) })
                } else {
                    LandscapeMediaCard(item = item, onClick = { onOpen(item) })
                }
            }
        }
    }
}

@Composable
private fun ShelfHeader(title: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 18.dp, end = 14.dp, top = 18.dp, bottom = 7.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            title,
            color = Color.White,
            fontSize = 18.sp,
            lineHeight = 22.sp,
            fontWeight = FontWeight.Bold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
        Spacer(Modifier.weight(1f))
        Icon(
            Icons.AutoMirrored.Filled.KeyboardArrowRight,
            contentDescription = null,
            tint = Color.White.copy(alpha = 0.66f),
            modifier = Modifier.size(24.dp)
        )
    }
}

@Composable
private fun NoirHero(item: CatalogItem, onOpen: (CatalogItem) -> Unit) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(410.dp)
            .clickable { onOpen(item) }
    ) {
        AsyncImage(
            model = item.heroBackdropUrl.ifBlank { item.backdropUrl },
            contentDescription = item.title,
            contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxSize()
        )
        Box(
            Modifier.fillMaxSize().background(
                Brush.horizontalGradient(
                    listOf(Color.Black.copy(alpha = 0.32f), Color.Transparent, Color.Transparent)
                )
            )
        )
        Box(
            Modifier.fillMaxSize().background(
                Brush.verticalGradient(
                    0f to Color.Black.copy(alpha = 0.10f),
                    0.48f to Color.Transparent,
                    0.76f to Color.Black.copy(alpha = 0.74f),
                    1f to Color(0xFF06070A)
                )
            )
        )

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .statusBarsPadding()
                .padding(horizontal = 20.dp, vertical = 16.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text(
                    "SALI",
                    color = SaliGreen,
                    fontSize = 24.sp,
                    lineHeight = 24.sp,
                    fontWeight = FontWeight.Black,
                    letterSpacing = 4.sp
                )
                Text(
                    "C I N E M A",
                    color = Color.White,
                    fontSize = 9.sp,
                    lineHeight = 12.sp,
                    fontWeight = FontWeight.Medium
                )
            }
            Spacer(Modifier.weight(1f))
            Icon(
                Icons.Outlined.NotificationsNone,
                contentDescription = "Bildirimler",
                tint = Color.White,
                modifier = Modifier.size(27.dp)
            )
        }

        Column(
            modifier = Modifier
                .align(Alignment.BottomStart)
                .fillMaxWidth()
                .padding(horizontal = 20.dp, vertical = 22.dp)
        ) {
            Text(
                item.title,
                color = Color.White,
                fontSize = 16.sp,
                lineHeight = 20.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Spacer(Modifier.height(5.dp))
            Text(
                item.overview,
                color = Color.White.copy(alpha = 0.84f),
                fontSize = 13.sp,
                lineHeight = 18.sp,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis
            )
            Spacer(Modifier.height(13.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                repeat(5) { index ->
                    Box(
                        Modifier
                            .width(if (index == 0) 28.dp else 22.dp)
                            .height(3.dp)
                            .background(
                                if (index == 0) SaliGreen else Color.White.copy(alpha = 0.22f),
                                RoundedCornerShape(50.dp)
                            )
                    )
                }
            }
        }
    }
}

@Composable
fun ErrorState(message: String, retry: () -> Unit) {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(message, color = MaterialTheme.colorScheme.error)
            Spacer(Modifier.height(14.dp))
            Button(onClick = retry) { Text("Tekrar Dene") }
        }
    }
}

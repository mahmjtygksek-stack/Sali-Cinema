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
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.outlined.NotificationsNone
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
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
import com.salicinema.app.data.CatalogRow
import com.salicinema.app.data.ContinueWatchingItem
import com.salicinema.app.ui.LoadState
import com.salicinema.app.ui.MainViewModel
import com.salicinema.app.ui.components.LandscapeMediaCard
import com.salicinema.app.ui.components.PosterMediaCard
import com.salicinema.app.ui.theme.SaliBlack
import com.salicinema.app.ui.theme.SaliGlass
import com.salicinema.app.ui.theme.SaliGreen
import com.salicinema.app.ui.theme.SaliMuted
import com.salicinema.app.ui.theme.SaliStroke
import com.salicinema.app.ui.theme.SaliSurface
import com.salicinema.app.ui.theme.SaliSurfaceRaised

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

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    listOf(
                        Color(0xFF110B1D),
                        SaliBlack,
                        SaliBlack
                    )
                )
            )
    ) {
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
                    contentPadding = PaddingValues(bottom = 28.dp)
                ) {
                    item { PremiumHeader() }
                    home.hero?.let { hero -> item { FeaturedCard(hero, onOpen) } }
                    if (continueWatching.isNotEmpty()) {
                        item {
                            ContinueWatchingShelf(
                                items = continueWatching,
                                onResume = onResume,
                                onRemove = viewModel::removeContinueWatching
                            )
                        }
                    }
                    items(home.rows, key = { it.id }) { row -> PremiumShelf(row, onOpen) }
                }
            }
        }
    }
}

@Composable
private fun PremiumHeader() {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .padding(top = 10.dp, bottom = 8.dp)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 18.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                modifier = Modifier
                    .size(42.dp)
                    .background(
                        Brush.linearGradient(
                            listOf(Color(0xFFA78BFA), Color(0xFF6D3EE8))
                        ),
                        RoundedCornerShape(14.dp)
                    ),
                contentAlignment = Alignment.Center
            ) {
                Text(
                    text = "S",
                    color = Color.White,
                    fontSize = 19.sp,
                    fontWeight = FontWeight.Black
                )
            }
            Spacer(Modifier.width(11.dp))
            Column {
                Text(
                    text = "SALI CINEMA",
                    color = Color.White,
                    fontSize = 15.sp,
                    lineHeight = 17.sp,
                    fontWeight = FontWeight.ExtraBold,
                    letterSpacing = 1.4.sp
                )
                Text(
                    text = "Sana özel sinema deneyimi",
                    color = SaliMuted,
                    fontSize = 10.sp
                )
            }
            Spacer(Modifier.weight(1f))
            HeaderIcon(Icons.Outlined.Search, "Ara")
            Spacer(Modifier.width(8.dp))
            HeaderIcon(Icons.Outlined.NotificationsNone, "Bildirimler")
        }

        LazyRow(
            contentPadding = PaddingValues(horizontal = 18.dp, vertical = 15.dp),
            horizontalArrangement = Arrangement.spacedBy(9.dp)
        ) {
            item { CategoryTab("Ana Sayfa", true) }
            item { CategoryTab("Diziler", false) }
            item { CategoryTab("Filmler", false) }
            item { CategoryTab("Yeni", false) }
            item { CategoryTab("Çocuk", false) }
        }
    }
}

@Composable
private fun HeaderIcon(icon: androidx.compose.ui.graphics.vector.ImageVector, description: String) {
    IconButton(
        onClick = {},
        modifier = Modifier
            .size(42.dp)
            .clip(RoundedCornerShape(15.dp))
            .background(SaliGlass)
    ) {
        Icon(icon, contentDescription = description, tint = Color.White, modifier = Modifier.size(20.dp))
    }
}

@Composable
private fun CategoryTab(text: String, selected: Boolean) {
    Text(
        text = text,
        modifier = Modifier
            .background(
                if (selected) SaliGreen else SaliGlass,
                RoundedCornerShape(50.dp)
            )
            .padding(horizontal = 15.dp, vertical = 9.dp),
        color = if (selected) Color.White else Color.White.copy(alpha = 0.74f),
        fontSize = 11.sp,
        fontWeight = FontWeight.Bold
    )
}

@Composable
private fun FeaturedCard(item: CatalogItem, onOpen: (CatalogItem) -> Unit) {
    Card(
        onClick = { onOpen(item) },
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp),
        shape = RoundedCornerShape(30.dp),
        colors = CardDefaults.cardColors(containerColor = SaliSurface),
        border = BorderStroke(1.dp, Color.White.copy(alpha = 0.16f)),
        elevation = CardDefaults.cardElevation(defaultElevation = 0.dp, pressedElevation = 10.dp)
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(430.dp)
        ) {
            AsyncImage(
                model = item.heroBackdropUrl.ifBlank { item.backdropUrl.ifBlank { item.posterUrl } },
                contentDescription = item.title,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize()
            )
            Box(
                Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            0f to Color.Black.copy(alpha = 0.08f),
                            0.42f to Color.Transparent,
                            0.72f to Color.Black.copy(alpha = 0.48f),
                            1f to Color(0xF30B0812)
                        )
                    )
            )

            Row(
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .padding(16.dp)
                    .background(Color.Black.copy(alpha = 0.52f), RoundedCornerShape(50.dp))
                    .padding(horizontal = 10.dp, vertical = 7.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(7.dp)
            ) {
                Box(Modifier.size(7.dp).background(SaliGreen, CircleShape))
                Text(
                    text = "GÜNÜN SEÇİMİ",
                    color = Color.White,
                    fontSize = 9.sp,
                    fontWeight = FontWeight.ExtraBold,
                    letterSpacing = 1.1.sp
                )
            }

            Column(
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .fillMaxWidth()
                    .padding(20.dp)
            ) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    MetaBadge(if (item.type == "tv") "DİZİ" else "FİLM", true)
                    item.year?.let { MetaBadge(it.toString(), false) }
                    if (item.rating > 0.0) MetaBadge("★ ${String.format("%.1f", item.rating)}", false)
                }
                Spacer(Modifier.height(12.dp))
                Text(
                    text = item.title,
                    color = Color.White,
                    fontSize = 32.sp,
                    lineHeight = 34.sp,
                    fontWeight = FontWeight.Black,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    letterSpacing = (-0.5).sp
                )
                if (item.overview.isNotBlank()) {
                    Spacer(Modifier.height(9.dp))
                    Text(
                        text = item.overview,
                        color = Color.White.copy(alpha = 0.76f),
                        fontSize = 12.sp,
                        lineHeight = 18.sp,
                        maxLines = 3,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                Spacer(Modifier.height(18.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Button(
                        onClick = { onOpen(item) },
                        shape = RoundedCornerShape(17.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = Color.White,
                            contentColor = Color(0xFF140E20)
                        ),
                        contentPadding = PaddingValues(horizontal = 22.dp, vertical = 13.dp)
                    ) {
                        Icon(Icons.Default.PlayArrow, contentDescription = null, modifier = Modifier.size(20.dp))
                        Spacer(Modifier.width(7.dp))
                        Text("Oynat", fontWeight = FontWeight.ExtraBold)
                    }
                    IconButton(
                        onClick = { onOpen(item) },
                        modifier = Modifier
                            .size(48.dp)
                            .clip(RoundedCornerShape(17.dp))
                            .background(SaliGlass)
                    ) {
                        Icon(Icons.Default.Add, contentDescription = "Listeme ekle", tint = Color.White)
                    }
                }
            }
        }
    }
}

@Composable
private fun MetaBadge(text: String, accent: Boolean) {
    Text(
        text = text,
        modifier = Modifier
            .background(
                if (accent) SaliGreen else Color.Black.copy(alpha = 0.50f),
                RoundedCornerShape(50.dp)
            )
            .padding(horizontal = 9.dp, vertical = 5.dp),
        color = Color.White,
        fontSize = 9.sp,
        fontWeight = FontWeight.ExtraBold,
        letterSpacing = 0.4.sp
    )
}

@Composable
private fun ContinueWatchingShelf(
    items: List<ContinueWatchingItem>,
    onResume: (ContinueWatchingItem) -> Unit,
    onRemove: (String) -> Unit
) {
    SectionHeader("İzlemeye Devam Et", "Kaldığın yerden")
    LazyRow(
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 2.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp)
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
    } else 0f

    Card(
        onClick = onClick,
        modifier = Modifier.width(242.dp),
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = SaliSurfaceRaised),
        border = BorderStroke(1.dp, SaliStroke),
        elevation = CardDefaults.cardElevation(defaultElevation = 0.dp, pressedElevation = 8.dp)
    ) {
        Column {
            Box(Modifier.fillMaxWidth().height(140.dp)) {
                AsyncImage(
                    model = item.backdropUrl.ifBlank { item.posterUrl },
                    contentDescription = item.title,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
                Box(
                    Modifier
                        .fillMaxSize()
                        .background(
                            Brush.verticalGradient(
                                0f to Color.Transparent,
                                0.54f to Color.Transparent,
                                1f to Color.Black.copy(alpha = 0.90f)
                            )
                        )
                )
                IconButton(
                    onClick = onRemove,
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(9.dp)
                        .size(29.dp)
                        .background(Color.Black.copy(alpha = 0.60f), CircleShape)
                ) {
                    Icon(
                        Icons.Default.Close,
                        contentDescription = "Listeden kaldır",
                        tint = Color.White,
                        modifier = Modifier.size(15.dp)
                    )
                }
                Column(
                    modifier = Modifier
                        .align(Alignment.BottomStart)
                        .fillMaxWidth()
                        .padding(13.dp)
                ) {
                    Text(
                        item.title,
                        color = Color.White,
                        fontSize = 14.sp,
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
                        fontSize = 10.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
            LinearProgressIndicator(
                progress = { progress },
                modifier = Modifier.fillMaxWidth().height(4.dp),
                color = SaliGreen,
                trackColor = Color.White.copy(alpha = 0.10f),
                drawStopIndicator = {}
            )
        }
    }
}

@Composable
private fun PremiumShelf(row: CatalogRow, onOpen: (CatalogItem) -> Unit) {
    Column(Modifier.padding(bottom = 6.dp)) {
        SectionHeader(row.title, "Tümünü gör")
        LazyRow(
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 2.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp)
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
private fun SectionHeader(title: String, trailing: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 17.dp, end = 14.dp, top = 28.dp, bottom = 12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                text = title,
                color = Color.White,
                fontSize = 20.sp,
                lineHeight = 24.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            if (trailing.isNotBlank() && trailing != "Tümünü gör") {
                Text(
                    text = trailing,
                    color = SaliMuted,
                    fontSize = 10.sp,
                    modifier = Modifier.padding(top = 2.dp)
                )
            }
        }
        if (trailing == "Tümünü gör") {
            Text(
                text = trailing,
                color = SaliMuted,
                fontSize = 10.sp,
                fontWeight = FontWeight.SemiBold
            )
            Icon(
                Icons.AutoMirrored.Filled.KeyboardArrowRight,
                contentDescription = null,
                tint = SaliMuted,
                modifier = Modifier.size(20.dp)
            )
        }
    }
}

@Composable
fun ErrorState(message: String, retry: () -> Unit) {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Column(
            modifier = Modifier.padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Text(message, color = MaterialTheme.colorScheme.error)
            Spacer(Modifier.height(14.dp))
            Button(
                onClick = retry,
                colors = ButtonDefaults.buttonColors(containerColor = SaliGreen)
            ) {
                Text("Tekrar Dene", color = Color.White, fontWeight = FontWeight.Bold)
            }
        }
    }
}

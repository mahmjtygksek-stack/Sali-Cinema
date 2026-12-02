package com.salicinema.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import coil3.compose.AsyncImage
import com.salicinema.app.data.*
import com.salicinema.app.ui.LoadState
import com.salicinema.app.ui.MainViewModel
import com.salicinema.app.ui.components.HomeLoadingSkeleton
import com.salicinema.app.ui.theme.*

@Composable
fun HomeScreen(viewModel: MainViewModel, onOpen: (CatalogItem) -> Unit,
    onResume: (ContinueWatchingItem) -> Unit, onSearch: () -> Unit = {},
    onProfile: () -> Unit = {}, onPlay: (CatalogItem) -> Unit = onOpen) {
    val state by viewModel.home.collectAsStateWithLifecycle()
    val continued by viewModel.continueWatching.collectAsStateWithLifecycle()
    val watchlist by viewModel.watchlistEntries.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { if (state is LoadState.Idle) viewModel.loadHome() }
    when (val value = state) {
        LoadState.Idle, LoadState.Loading -> HomeLoadingSkeleton()
        is LoadState.Failed -> ErrorState(value.message, viewModel::loadHome)
        is LoadState.Ready -> StreamingHomeContent(value.value, continued,
            watchlist.filter { it.added }.map { it.mediaId }.toSet(), onOpen, onPlay, onResume,
            viewModel::removeContinueWatching, viewModel::toggleCatalogWatchlist, onSearch, onProfile)
    }
}

@Composable
internal fun StreamingHomeContent(home: HomeResponse, continued: List<ContinueWatchingItem>, watchlist: Set<String>,
    onOpen: (CatalogItem) -> Unit, onPlay: (CatalogItem) -> Unit, onResume: (ContinueWatchingItem) -> Unit,
    onRemove: (String) -> Unit, onWatchlist: (CatalogItem) -> Unit, onSearch: () -> Unit, onProfile: () -> Unit) {
    var filter by rememberSaveable { mutableStateOf("all") }
    var categories by remember { mutableStateOf(false) }
    val rows = remember(home, filter) {
        home.rows.map { row -> row.copy(items = row.items.filter { filter == "all" || it.type == filter }
            .distinctBy { "${it.type}-${it.id}" }) }.filter { it.items.isNotEmpty() }
    }
    val hero = remember(home, filter, rows) { home.hero?.takeIf { filter == "all" || it.type == filter } ?: rows.firstOrNull()?.items?.firstOrNull() }
    val resumeItems = remember(continued, filter) { continued.filter { filter == "all" || it.type == filter } }
    LazyColumn(modifier = Modifier.fillMaxSize().testTag("streaming-home")
        .background(Brush.verticalGradient(listOf(Color(0xFF3D4540), SaliBlack), endY = 1600f)), contentPadding = PaddingValues(bottom = 24.dp)) {
        item(key = "header") {
            Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("S", color = SaliAccent, fontSize = 32.sp, fontWeight = FontWeight.Black)
                Text("Ana Sayfa", color = Color.White, fontSize = 23.sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.weight(1f).padding(start = 9.dp))
                IconButton(onClick = onSearch) { Icon(Icons.Outlined.Search, "Ara", tint = Color.White) }
                IconButton(onClick = onProfile) { Icon(Icons.Outlined.Settings, "Ayarlar", tint = Color.White) }
            }
            LazyRow(contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(listOf("all" to "Tümü", "tv" to "Diziler", "movie" to "Filmler")) { (value, label) ->
                    FilterChip(selected = filter == value, onClick = { filter = value }, label = { Text(label) },
                        shape = RoundedCornerShape(14.dp), modifier = Modifier.heightIn(min = 44.dp),
                        colors = FilterChipDefaults.filterChipColors(containerColor = Color.White.copy(alpha = .08f), labelColor = Color.White,
                            selectedContainerColor = Color.White, selectedLabelColor = Color.Black))
                }
                item { OutlinedButton(onClick = { categories = true }, shape = RoundedCornerShape(14.dp), border = BorderStroke(1.dp, Color.Gray),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.White)) { Text("Kategoriler"); Icon(Icons.Default.ArrowDropDown, null) } }
            }
        }
        hero?.let { featured -> item(key = "hero-${featured.type}-${featured.id}") {
            StreamingHero(featured, "tmdb-${featured.type}-${featured.id}" in watchlist,
                { onOpen(featured) }, { onPlay(featured) }, { onWatchlist(featured) })
        } }
        if (resumeItems.isNotEmpty()) item(key = "continue") {
            StreamingShelfTitle("İzlemeye devam et")
            LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(resumeItems, key = { it.mediaKey }) { item -> ContinuePoster(item, { onResume(item) }, { onRemove(item.mediaKey) }) }
            }
        }
        items(rows, key = { it.id }) { row ->
            StreamingShelfTitle(row.title)
            LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(row.items, key = { "${it.type}-${it.id}" }) { item -> StreamingPoster(item) { onOpen(item) } }
            }
        }
        if (hero == null) item { Text("Bu kategoride içerik bulunamadı.", color = SaliMuted, modifier = Modifier.padding(24.dp)) }
    }
    if (categories) AlertDialog(onDismissRequest = { categories = false }, containerColor = SaliSurface, title = { Text("Kategoriler") }, text = {
        Column { listOf("all" to "Tümü", "movie" to "Filmler", "tv" to "Diziler").forEach { (value, label) ->
            TextButton(onClick = { filter = value; categories = false }, modifier = Modifier.fillMaxWidth()) { Text(label, color = Color.White) }
        } }
    }, confirmButton = { TextButton(onClick = { categories = false }) { Text("Kapat") } })
}

@Composable
private fun StreamingHero(item: CatalogItem, listed: Boolean, onOpen: () -> Unit, onPlay: () -> Unit, onList: () -> Unit) {
    BoxWithConstraints(Modifier.fillMaxWidth().padding(horizontal = 24.dp)) {
        val height = (maxWidth * 1.22f).coerceIn(350.dp, 520.dp)
        Box(Modifier.fillMaxWidth().height(height).clip(RoundedCornerShape(10.dp)).background(Color(0xFF29362E))) {
            AsyncImage(model = item.heroBackdropUrl.ifBlank { item.backdropUrl.ifBlank { item.posterUrl } },
                contentDescription = "${item.title}, ayrıntılar", contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize().clickable(onClick = onOpen))
            Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0f to Color.Transparent, .5f to Color.Transparent, 1f to Color(0xFF29362E))))
            Column(Modifier.align(Alignment.BottomCenter).padding(14.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(item.title, color = Color.White, fontSize = 28.sp, fontWeight = FontWeight.ExtraBold, textAlign = TextAlign.Center,
                    maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.clickable(onClick = onOpen).testTag("featured-title"))
                Text(listOfNotNull(item.year?.toString(), if (item.type == "tv") "Dizi" else "Film", item.rating.takeIf { it > 0 }?.let { "★ %.1f".format(it) }).joinToString("  ·  "),
                    fontSize = 12.sp, color = Color.White, modifier = Modifier.padding(top = 12.dp, bottom = 14.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = onPlay, modifier = Modifier.weight(1f).heightIn(min = 44.dp).testTag("featured-play"), shape = RoundedCornerShape(4.dp),
                        contentPadding = PaddingValues(horizontal = 8.dp), colors = ButtonDefaults.buttonColors(containerColor = Color.White, contentColor = Color.Black)) {
                        Icon(Icons.Default.PlayArrow, null); Spacer(Modifier.width(5.dp)); Text(if (item.type == "tv") "Bölümler" else "Oynat", fontWeight = FontWeight.Bold)
                    }
                    Button(onClick = onList, modifier = Modifier.weight(1f).heightIn(min = 44.dp).testTag("featured-watchlist"), shape = RoundedCornerShape(4.dp),
                        contentPadding = PaddingValues(horizontal = 8.dp), colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF526058), contentColor = Color.White)) {
                        Icon(if (listed) Icons.Default.Check else Icons.Default.Add, if (listed) "Listemde" else "Listeme ekle")
                        Spacer(Modifier.width(5.dp)); Text("Listem", fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}

@Composable
internal fun StreamingShelfTitle(title: String) {
    Text(title, color = Color.White, fontSize = 19.sp, fontWeight = FontWeight.Bold,
        modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 24.dp, bottom = 10.dp))
}

@Composable
internal fun StreamingPoster(item: CatalogItem, onOpen: () -> Unit) {
    Box(Modifier.width(120.dp).aspectRatio(2f / 3f).clip(RoundedCornerShape(4.dp)).background(SaliSurface).clickable(onClick = onOpen)) {
        Text(item.title, color = Color.White, fontSize = 13.sp, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.align(Alignment.Center).padding(10.dp))
        AsyncImage(model = item.posterUrl.ifBlank { item.backdropUrl }, contentDescription = item.title, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
    }
}

@Composable
private fun ContinuePoster(item: ContinueWatchingItem, onResume: () -> Unit, onRemove: () -> Unit) {
    val progress = if (item.durationMs > 0) (item.progressMs.toFloat() / item.durationMs).coerceIn(0f, 1f) else 0f
    Column(Modifier.width(120.dp).clip(RoundedCornerShape(4.dp)).background(SaliSurface)) {
        Box(Modifier.fillMaxWidth().height(180.dp).clickable(onClick = onResume)) {
            AsyncImage(model = item.posterUrl.ifBlank { item.backdropUrl }, contentDescription = item.title, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
            Icon(Icons.Default.PlayCircleOutline, "${item.title}, devam et", tint = Color.White,
                modifier = Modifier.align(Alignment.Center).size(44.dp).background(Color.Black.copy(alpha = .45f), CircleShape))
        }
        LinearProgressIndicator(progress = { progress }, color = SaliAccent, trackColor = Color.DarkGray,
            modifier = Modifier.fillMaxWidth().height(3.dp), drawStopIndicator = {})
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(item.title, color = Color.White, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(start = 7.dp))
            IconButton(onClick = onRemove, modifier = Modifier.size(48.dp)) { Icon(Icons.Default.Close, "${item.title}, devam listesinden kaldır", modifier = Modifier.size(18.dp)) }
        }
    }
}

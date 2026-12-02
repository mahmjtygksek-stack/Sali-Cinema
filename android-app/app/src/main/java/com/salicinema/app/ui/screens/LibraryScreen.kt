package com.salicinema.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Bookmark
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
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
import com.salicinema.app.ui.LoadState
import com.salicinema.app.ui.MainViewModel
import com.salicinema.app.ui.theme.SaliBlack
import com.salicinema.app.ui.theme.SaliGreen
import com.salicinema.app.ui.theme.SaliMuted

@Composable
fun LibraryScreen(viewModel: MainViewModel, onDeviceFiles: () -> Unit = {}, onOpen: (CatalogItem) -> Unit) {
    val entries by viewModel.watchlistEntries.collectAsState()
    val homeState by viewModel.home.collectAsState()
    val home = (homeState as? LoadState.Ready)?.value
    val catalog = remember(home) {
        (listOfNotNull(home?.hero) + home?.rows.orEmpty().flatMap { it.items })
            .associateBy { "tmdb-${if (it.type == "tv") "tv" else "movie"}-${it.id}" }
    }
    val items = entries
        .filter { it.added }
        .sortedByDescending { it.updatedAt }
        .mapNotNull { entry ->
            catalog[entry.mediaId] ?: parseFallbackItem(entry.mediaId)
        }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(Brush.verticalGradient(listOf(Color(0xFF181818), SaliBlack, SaliBlack)))
            ,
        contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 22.dp, bottom = 110.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Text("KÜTÜPHANE", color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.Black, letterSpacing = 2.sp)
            Text("Listem", style = MaterialTheme.typography.headlineLarge, modifier = Modifier.padding(top = 6.dp))
            Text(
                "PC ve telefonunda ortak duran seçkilerin.",
                color = SaliMuted,
                modifier = Modifier.padding(top = 4.dp, bottom = 14.dp)
            )
        }

        item {
            androidx.compose.material3.OutlinedButton(onClick = onDeviceFiles, modifier = Modifier.fillMaxWidth()) {
                Text("Cihazımdaki Filmler · Dosya aç")
            }
        }
        if (items.isEmpty()) {
            item {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(220.dp)
                        .background(Color.White.copy(alpha = 0.035f), RoundedCornerShape(8.dp)),
                    contentAlignment = Alignment.Center
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Icon(Icons.Default.Bookmark, contentDescription = null, tint = Color.White, modifier = Modifier.size(34.dp))
                        Text("Listen henüz boş", color = Color.White, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 12.dp))
                        Text("Bir yapımın detayından Listeme ekle'ye dokun.", color = SaliMuted, fontSize = 12.sp)
                    }
                }
            }
        } else {
            items(items, key = { "${it.type}-${it.id}" }) { item ->
                Card(
                    onClick = { onOpen(item) },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(6.dp),
                    colors = CardDefaults.cardColors(containerColor = Color(0xFF181818)),
                    border = BorderStroke(1.dp, Color.White.copy(alpha = 0.09f))
                ) {
                    Row(Modifier.padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            Modifier
                                .size(width = 128.dp, height = 78.dp)
                                .background(Color.White.copy(alpha = 0.05f), RoundedCornerShape(16.dp))
                        ) {
                            AsyncImage(
                                model = item.backdropUrl.ifBlank { item.posterUrl },
                                contentDescription = item.title,
                                contentScale = ContentScale.Crop,
                                modifier = Modifier.fillMaxSize()
                            )
                        }
                        Spacer(Modifier.width(14.dp))
                        Column(Modifier.weight(1f)) {
                            Text(
                                item.title.ifBlank { "TMDB #${item.id}" },
                                color = Color.White,
                                fontWeight = FontWeight.ExtraBold,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                listOfNotNull(
                                    item.year?.toString(),
                                    if (item.type == "tv") "Dizi" else "Film"
                                ).joinToString("  •  "),
                                color = SaliMuted,
                                fontSize = 11.sp,
                                modifier = Modifier.padding(top = 5.dp)
                            )
                        }
                    }
                }
            }
        }
    }
}

private fun parseFallbackItem(mediaId: String): CatalogItem? {
    val match = Regex("^tmdb-(movie|tv)-(\\d+)$").matchEntire(mediaId) ?: return null
    return CatalogItem(
        id = match.groupValues[2].toIntOrNull() ?: return null,
        type = match.groupValues[1],
        title = "TMDB #${match.groupValues[2]}"
    )
}

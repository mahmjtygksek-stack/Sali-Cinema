package com.salicinema.app.ui.screens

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
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.salicinema.app.data.CatalogItem
import com.salicinema.app.ui.LoadState
import com.salicinema.app.ui.MainViewModel
import com.salicinema.app.ui.components.PosterMediaCard
import com.salicinema.app.ui.components.SearchLoadingSkeleton
import com.salicinema.app.ui.theme.SaliGreen
import com.salicinema.app.ui.theme.SaliMuted
import com.salicinema.app.ui.theme.SaliSurfaceRaised
import kotlinx.coroutines.delay

@Composable
fun SearchScreen(viewModel: MainViewModel, onOpen: (CatalogItem) -> Unit) {
    val state by viewModel.search.collectAsState()
    val recentSearches by viewModel.recentSearches.collectAsState()
    var query by rememberSaveable { mutableStateOf("") }
    var selectedType by rememberSaveable { mutableStateOf("all") }
    val keyboard = LocalSoftwareKeyboardController.current

    LaunchedEffect(query) {
        delay(320)
        viewModel.search(query)
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    listOf(Color(0xFF080808), Color(0xFF080808))
                )
            )

            .padding(horizontal = 18.dp, vertical = 18.dp)
    ) {
        Text(
            "SALI CINEMA",
            color = Color.White,
            fontSize = 10.sp,
            fontWeight = FontWeight.Black,
            letterSpacing = 2.sp
        )
        Text(
            "Ara",
            style = MaterialTheme.typography.headlineLarge,
            modifier = Modifier.padding(top = 7.dp)
        )
        Text(
            "Film ve diziler arasında hızlıca ara",
            color = SaliMuted,
            modifier = Modifier.padding(top = 5.dp, bottom = 18.dp)
        )

        TextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text("Film, dizi veya oyuncu ara") },
            leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
            trailingIcon = {
                if (query.isNotBlank()) {
                    IconButton(onClick = { query = "" }) {
                        Icon(Icons.Default.Close, contentDescription = "Aramayı temizle")
                    }
                }
            },
            singleLine = true,
            shape = RoundedCornerShape(6.dp),
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(
                onSearch = {
                    viewModel.search(query)
                    keyboard?.hide()
                }
            ),
            colors = TextFieldDefaults.colors(
                focusedContainerColor = SaliSurfaceRaised.copy(alpha = 0.96f),
                unfocusedContainerColor = SaliSurfaceRaised.copy(alpha = 0.88f),
                focusedIndicatorColor = Color.Transparent,
                unfocusedIndicatorColor = Color.Transparent,
                cursorColor = SaliGreen,
                focusedLeadingIconColor = SaliGreen
            ),
            modifier = Modifier.fillMaxWidth()
        )

        when (val value = state) {
            LoadState.Idle -> SearchDiscovery(
                recentSearches = recentSearches,
                onSearch = { query = it },
                onClearRecent = viewModel::clearRecentSearches
            )

            LoadState.Loading -> SearchLoadingSkeleton()

            is LoadState.Failed -> {
                Text(
                    value.message,
                    color = MaterialTheme.colorScheme.error,
                    modifier = Modifier.padding(top = 22.dp)
                )
            }

            is LoadState.Ready -> {
                val filtered = when (selectedType) {
                    "movie" -> value.value.filter { it.type == "movie" }
                    "tv" -> value.value.filter { it.type == "tv" }
                    else -> value.value
                }

                Row(
                    modifier = Modifier.padding(top = 14.dp, bottom = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    SearchFilter("Tümü", "all", selectedType) { selectedType = it }
                    SearchFilter("Filmler", "movie", selectedType) { selectedType = it }
                    SearchFilter("Diziler", "tv", selectedType) { selectedType = it }
                }

                Text(
                    "${filtered.size} sonuç",
                    color = Color.White,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 0.8.sp,
                    modifier = Modifier.padding(bottom = 10.dp)
                )

                if (filtered.isEmpty()) {
                    EmptySearchResult(query)
                } else {
                    LazyVerticalGrid(
                        columns = GridCells.Adaptive(145.dp),
                        contentPadding = PaddingValues(bottom = 32.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalArrangement = Arrangement.spacedBy(20.dp),
                        modifier = Modifier.fillMaxSize()
                    ) {
                        items(filtered, key = { "${it.type}-${it.id}" }) { item ->
                            PosterMediaCard(item, { onOpen(item) })
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SearchDiscovery(
    recentSearches: List<String>,
    onSearch: (String) -> Unit,
    onClearRecent: () -> Unit
) {
    val suggestions = listOf("Bilim Kurgu", "Gerilim", "Komedi", "Suç", "Aksiyon", "Dram")
    Column(Modifier.padding(top = 24.dp)) {
        if (recentSearches.isNotEmpty()) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    Icons.Default.History,
                    contentDescription = null,
                    tint = Color.White
                )
                Text(
                    "Son aramalar",
                    color = Color.White,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(start = 8.dp)
                )
                Spacer(Modifier.weight(1f))
                Text(
                    "Temizle",
                    color = Color.White,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier
                        .clickable(onClick = onClearRecent)
                        .padding(8.dp)
                )
            }
            LazyRow(
                contentPadding = PaddingValues(top = 12.dp, bottom = 20.dp),
                horizontalArrangement = Arrangement.spacedBy(9.dp)
            ) {
                items(recentSearches) { recent ->
                    SearchSuggestion(recent) { onSearch(recent) }
                }
            }
        }

        Text(
            "Türlere göz at",
            color = Color.White,
            fontSize = 18.sp,
            fontWeight = FontWeight.Bold
        )
        Text(
            "Bir kategori seçerek hızlıca keşfet",
            color = SaliMuted,
            fontSize = 12.sp,
            modifier = Modifier.padding(top = 4.dp, bottom = 13.dp)
        )
        LazyRow(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
            items(suggestions) { suggestion ->
                SearchSuggestion(suggestion) { onSearch(suggestion) }
            }
        }

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 24.dp)
                .background(SaliSurfaceRaised.copy(alpha = 0.64f), RoundedCornerShape(6.dp))
                .padding(19.dp)
        ) {
            Column {
                Text(
                    "Akıllı arama",
                    color = Color.White,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    "Film, dizi, orijinal ad veya oyuncu adıyla arama yapabilirsin.",
                    color = SaliMuted,
                    fontSize = 12.sp,
                    lineHeight = 18.sp,
                    modifier = Modifier.padding(top = 5.dp)
                )
            }
        }
    }
}

@Composable
private fun SearchSuggestion(text: String, onClick: () -> Unit) {
    Text(
        text = text,
        color = Color.White.copy(alpha = 0.88f),
        fontSize = 12.sp,
        fontWeight = FontWeight.SemiBold,
        modifier = Modifier
            .background(SaliSurfaceRaised, RoundedCornerShape(50.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 15.dp, vertical = 10.dp)
    )
}

@Composable
private fun SearchFilter(
    label: String,
    value: String,
    selectedValue: String,
    onSelect: (String) -> Unit
) {
    FilterChip(
        selected = selectedValue == value,
        onClick = { onSelect(value) },
        label = { Text(label, fontSize = 11.sp) },
        colors = FilterChipDefaults.filterChipColors(
            selectedContainerColor = SaliGreen,
            selectedLabelColor = Color.White,
            containerColor = SaliSurfaceRaised,
            labelColor = SaliMuted
)
    )
}

@Composable
private fun EmptySearchResult(query: String) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 18.dp)
            .background(SaliSurfaceRaised.copy(alpha = 0.65f), RoundedCornerShape(6.dp))
            .padding(22.dp)
    ) {
        Column {
            Text("Sonuç bulunamadı", color = Color.White, fontWeight = FontWeight.Bold)
            Text(
                "“$query” için başka bir yazım veya daha kısa bir ifade dene.",
                color = SaliMuted,
                fontSize = 12.sp,
                lineHeight = 18.sp,
                modifier = Modifier.padding(top = 6.dp)
            )
        }
    }
}

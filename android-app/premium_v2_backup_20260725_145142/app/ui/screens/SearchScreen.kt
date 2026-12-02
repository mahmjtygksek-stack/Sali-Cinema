package com.salicinema.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.salicinema.app.data.CatalogItem
import com.salicinema.app.ui.LoadState
import com.salicinema.app.ui.MainViewModel
import com.salicinema.app.ui.components.PosterMediaCard
import com.salicinema.app.ui.theme.SaliBlue
import com.salicinema.app.ui.theme.SaliGreen
import com.salicinema.app.ui.theme.SaliMuted
import com.salicinema.app.ui.theme.SaliSurfaceRaised
import kotlinx.coroutines.delay

@Composable
fun SearchScreen(viewModel: MainViewModel, onOpen: (CatalogItem) -> Unit) {
    val state by viewModel.search.collectAsState()
    var query by remember { mutableStateOf("") }
    LaunchedEffect(query) {
        delay(350)
        viewModel.search(query)
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    listOf(SaliGreen.copy(alpha = 0.08f), Color.Transparent, Color.Transparent)
                )
            )
            .statusBarsPadding()
            .padding(horizontal = 18.dp, vertical = 20.dp)
    ) {
        Text("KEŞFET", color = SaliGreen, fontSize = 10.sp, fontWeight = FontWeight.Black, letterSpacing = 2.sp)
        Text("Ne izleyelim?", style = MaterialTheme.typography.headlineLarge, modifier = Modifier.padding(top = 7.dp))
        Text("Film ve diziler arasında hızlıca ara", color = SaliMuted, modifier = Modifier.padding(top = 5.dp, bottom = 22.dp))
        TextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text("Ne izlemek istiyorsun?") },
            leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
            singleLine = true,
            shape = RoundedCornerShape(22.dp),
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
        Spacer(Modifier.height(6.dp))
        when (val value = state) {
            LoadState.Idle -> {
                Text(
                    "Keşfetmeye başlamak için en az iki karakter yaz.",
                    color = SaliMuted,
                    fontSize = 13.sp,
                    modifier = Modifier
                        .padding(top = 24.dp)
                        .fillMaxWidth()
                        .background(SaliSurfaceRaised.copy(alpha = 0.55f), RoundedCornerShape(18.dp))
                        .padding(18.dp)
                )
            }
            LoadState.Loading -> CircularProgressIndicator(
                color = Color.White,
                strokeWidth = 2.dp,
                modifier = Modifier.padding(top = 30.dp).align(Alignment.CenterHorizontally)
            )
            is LoadState.Failed -> Text(value.message, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 22.dp))
            is LoadState.Ready -> {
                Text(
                    "${value.value.size} sonuc",
                    color = SaliGreen,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 1.sp,
                    modifier = Modifier.padding(top = 18.dp, bottom = 10.dp)
                )
                LazyVerticalGrid(
                    columns = GridCells.Adaptive(150.dp),
                    contentPadding = PaddingValues(bottom = 30.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalArrangement = Arrangement.spacedBy(20.dp),
                    modifier = Modifier.fillMaxSize().background(Color.Transparent)
                ) {
                    items(value.value, key = { "${it.type}-${it.id}" }) { item -> PosterMediaCard(item, { onOpen(item) }) }
                }
            }
        }
    }
}

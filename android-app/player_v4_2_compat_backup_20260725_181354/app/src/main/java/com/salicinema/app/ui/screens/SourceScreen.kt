package com.salicinema.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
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
import com.salicinema.app.data.SourceResponse
import com.salicinema.app.ui.LoadState
import com.salicinema.app.ui.MainViewModel
import com.salicinema.app.ui.theme.SaliBlue
import com.salicinema.app.ui.theme.SaliGreen
import com.salicinema.app.ui.theme.SaliMuted
import com.salicinema.app.ui.theme.SaliSurface
import com.salicinema.app.ui.theme.SaliSurfaceRaised
import com.salicinema.app.ui.theme.SaliViolet
import com.salicinema.app.ui.theme.SaliBlack

@Composable
fun SourceScreen(viewModel: MainViewModel, onBack: () -> Unit, onPlayer: () -> Unit) {
    val state by viewModel.source.collectAsState()
    val context by viewModel.sourceContext.collectAsState()
    var manualLink by remember { mutableStateOf("") }

    Box(Modifier.fillMaxSize().background(SaliBlack)) {
        AsyncImage(
            model = context?.item?.heroBackdropUrl?.ifBlank { context?.item?.backdropUrl.orEmpty() },
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxWidth().height(330.dp)
        )
        Box(
            Modifier.fillMaxWidth().height(350.dp).background(
                Brush.verticalGradient(
                    0f to Color.Black.copy(alpha = 0.28f),
                    0.55f to Color.Black.copy(alpha = 0.42f),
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

        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(start = 18.dp, top = 210.dp, end = 18.dp, bottom = 34.dp)
        ) {
            Text("KAYNAK MERKEZİ", color = SaliGreen, fontSize = 10.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 2.sp)
            Spacer(Modifier.height(8.dp))
            Text(
                context?.episode?.let { "${context?.item?.title} - S${context?.seasonNumber.toString().padStart(2, '0')}E${it.number.toString().padStart(2, '0')}" }
                    ?: context?.item?.title.orEmpty(),
                style = MaterialTheme.typography.headlineLarge,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
            context?.episode?.name?.takeIf { it.isNotBlank() }?.let {
                Text(it, color = SaliMuted, fontSize = 15.sp, modifier = Modifier.padding(top = 4.dp))
            }
            Text("Hazir kaynaklar kalite ve uyumluluk durumuna gore siralanir.", color = SaliMuted, fontSize = 13.sp, modifier = Modifier.padding(top = 9.dp))
            Spacer(Modifier.height(24.dp))

            when (val value = state) {
                LoadState.Idle -> Unit
                LoadState.Loading -> Row(verticalAlignment = Alignment.CenterVertically) {
                    CircularProgressIndicator(color = SaliGreen, strokeWidth = 2.dp, modifier = Modifier.size(24.dp))
                    Text("Kaynaklar araniyor...", modifier = Modifier.padding(start = 12.dp), color = SaliMuted)
                }
                is LoadState.Failed -> ErrorBanner(value.message)
                is LoadState.Ready -> {
                    val source = value.value
                    source.error?.let { ErrorBanner(it); Spacer(Modifier.height(12.dp)) }

                    val readyCandidate = source.streamUrl?.takeIf { it.isNotBlank() }?.let {
                        com.salicinema.app.data.SourceSuggestion(
                            streamUrl = it,
                            filename = source.filename,
                            filesize = source.filesize,
                            host = source.host
                        )
                    }
                    val playableSources = buildList {
                        if (readyCandidate != null) add(readyCandidate)
                        addAll(source.suggestions.filter { !it.streamUrl.isNullOrBlank() })
                    }.distinctBy { it.streamUrl }

                    val recommended = playableSources.firstOrNull { !isDolbyVisionSource(it.filename) }
                        ?: playableSources.firstOrNull()

                    if (recommended != null) {
                        val recommendedSource = SourceResponse(
                            streamUrl = recommended.streamUrl,
                            filename = recommended.filename,
                            filesize = recommended.filesize,
                            host = recommended.host
                        )
                        ReadySourceCard(
                            source = recommendedSource,
                            compatibilityLabel = if (isDolbyVisionSource(recommended.filename)) {
                                "Dolby Vision • cihazda siyah görüntü verebilir"
                            } else {
                                "Cihaz için önerilen uyumlu kaynak"
                            }
                        ) {
                            viewModel.play(recommendedSource)
                            onPlayer()
                        }
                    }

                    val otherSources = playableSources.filterNot { it.streamUrl == recommended?.streamUrl }
                        .sortedWith(
                            compareBy<com.salicinema.app.data.SourceSuggestion> { isDolbyVisionSource(it.filename) }
                                .thenByDescending { it.sourceProfile?.qualityTier ?: 0 }
                        )

                    if (otherSources.isNotEmpty()) {
                        Text("DIGER KAYNAKLAR", color = SaliMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.4.sp, modifier = Modifier.padding(bottom = 9.dp))
                    }

                    otherSources.forEach { suggestion ->
                        val suggestionSource = SourceResponse(
                            streamUrl = suggestion.streamUrl,
                            filename = suggestion.filename,
                            filesize = suggestion.filesize,
                            host = suggestion.host
                        )
                        val dolbyVision = isDolbyVisionSource(suggestion.filename)
                        Card(
                            modifier = Modifier.fillMaxWidth().padding(bottom = 10.dp).clickable(enabled = !suggestion.streamUrl.isNullOrBlank()) {
                                viewModel.play(suggestionSource)
                                onPlayer()
                            },
                            colors = CardDefaults.cardColors(containerColor = SaliSurface),
                            border = BorderStroke(
                                1.dp,
                                if (dolbyVision) Color(0xFFFFB45E).copy(alpha = 0.42f)
                                else Color.White.copy(alpha = 0.09f)
                            ),
                            shape = RoundedCornerShape(18.dp)
                        ) {
                            Row(Modifier.fillMaxWidth().padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text(suggestion.filename ?: "Kaynak", maxLines = 1, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.Bold)
                                    Text(
                                        if (dolbyVision) {
                                            "Dolby Vision • cihaz uyumsuz olabilir"
                                        } else {
                                            listOfNotNull(suggestion.sourceProfile?.label, suggestion.host).joinToString(" • ")
                                        },
                                        color = if (dolbyVision) Color(0xFFFFB45E) else SaliMuted,
                                        fontSize = 12.sp
                                    )
                                }
                                Icon(Icons.Default.PlayArrow, contentDescription = null, tint = Color.White.copy(alpha = 0.76f))
                            }
                        }
                    }
                }
            }

            Button(
                onClick = viewModel::findSource,
                colors = ButtonDefaults.buttonColors(containerColor = Color.White.copy(alpha = 0.10f)),
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.padding(top = 4.dp)
            ) {
                Icon(Icons.Default.Refresh, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text("Tekrar Ara")
            }

            Column(
                Modifier.fillMaxWidth().padding(top = 24.dp).background(SaliSurfaceRaised.copy(alpha = 0.92f), RoundedCornerShape(24.dp)).padding(20.dp)
            ) {
                Text("MANUEL KAYNAK", color = SaliGreen, fontSize = 10.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 1.5.sp)
                Spacer(Modifier.height(7.dp))
                Text("Otomatik eslesme yoksa Real-Debrid hoster linki veya magnet yapistir.", color = SaliMuted, fontSize = 13.sp)
                Spacer(Modifier.height(14.dp))
                OutlinedTextField(
                    value = manualLink,
                    onValueChange = { manualLink = it },
                    label = { Text("Link / Magnet") },
                    minLines = 4,
                    shape = RoundedCornerShape(18.dp),
                    modifier = Modifier.fillMaxWidth(),
                    leadingIcon = { Icon(Icons.Default.Link, contentDescription = null) },
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = SaliGreen,
                        unfocusedBorderColor = Color.White.copy(alpha = 0.16f)
                    )
                )
                Spacer(Modifier.height(12.dp))
                Button(
                    onClick = { viewModel.resolveManual(manualLink) },
                    enabled = manualLink.isNotBlank() && state !is LoadState.Loading,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(18.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = SaliGreen, contentColor = Color.Black)
                ) {
                    Icon(Icons.Default.PlayArrow, contentDescription = null)
                    Spacer(Modifier.width(7.dp))
                    Text("Coz ve Oynat", fontWeight = FontWeight.Black)
                }
            }
        }
    }
}

@Composable
private fun ErrorBanner(message: String) {
    Text(
        message,
        color = MaterialTheme.colorScheme.error,
        modifier = Modifier.fillMaxWidth().background(Color(0xFF2A0D18), RoundedCornerShape(18.dp)).padding(16.dp)
    )
}

private fun isDolbyVisionSource(filename: String?): Boolean {
    val value = filename.orEmpty().lowercase()
    return Regex("""(^|[. _-])(dv|dovi|dolby[. _-]?vision)([. _-]|$)""").containsMatchIn(value)
}

@Composable
private fun ReadySourceCard(source: SourceResponse, compatibilityLabel: String, onPlay: () -> Unit) {
    Card(
        modifier = Modifier.fillMaxWidth().padding(bottom = 16.dp),
        colors = CardDefaults.cardColors(containerColor = SaliSurfaceRaised.copy(alpha = 0.94f)),
        border = BorderStroke(1.dp, SaliGreen.copy(alpha = 0.38f)),
        shape = RoundedCornerShape(22.dp),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp)
    ) {
        Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("ÖNERİLEN KAYNAK", color = SaliGreen, fontSize = 10.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 1.2.sp)
                Text(source.filename ?: "Sali Cinema Stream", maxLines = 2, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 4.dp))
                Text(compatibilityLabel, color = SaliMuted, fontSize = 12.sp, modifier = Modifier.padding(top = 2.dp))
            }
            Button(
                onClick = onPlay,
                modifier = Modifier.size(48.dp),
                contentPadding = androidx.compose.foundation.layout.PaddingValues(0.dp),
                shape = CircleShape,
                colors = ButtonDefaults.buttonColors(containerColor = SaliGreen, contentColor = Color.Black)
            ) {
                Icon(Icons.Default.PlayArrow, contentDescription = "Oynat")
            }
        }
    }
}

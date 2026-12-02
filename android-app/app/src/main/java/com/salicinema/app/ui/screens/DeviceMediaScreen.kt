package com.salicinema.app.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.salicinema.app.ui.DeviceMediaViewModel

@Composable
fun DeviceMediaScreen(onBack: () -> Unit, model: DeviceMediaViewModel = viewModel()) {
    val films by model.films.collectAsState()
    val playback by model.playback.collectAsState()
    val busy by model.busy.collectAsState()
    val message by model.message.collectAsState()
    var query by rememberSaveable { mutableStateOf("") }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { it?.let { uri -> model.add(uri, false) } }
    val folder = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { it?.let { uri -> model.add(uri, true) } }
    if (playback != null) {
        PlayerScreen(playback, model::progress, {}, model::segment, model::stopSegment, model::subtitle, model::closePlayer)
        return
    }
    LazyColumn(Modifier.fillMaxSize().background(Color(0xFF0B0B0B)), contentPadding = PaddingValues(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            IconButton(onClick = onBack) { Icon(Icons.Default.ArrowBack, "Geri") }
            Text("Cihazımdaki Filmler", fontSize = 27.sp)
            Text("Dosyanı seç, kaldığın yerden devam et.", color = Color.LightGray, modifier = Modifier.padding(top = 8.dp))
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = { picker.launch(arrayOf("video/*", "application/octet-stream")) }, enabled = !busy, modifier = Modifier.weight(1f)) { Text("Dosya aç") }
                OutlinedButton(onClick = { folder.launch(null) }, enabled = !busy, modifier = Modifier.weight(1f)) { Text("Klasör ekle") }
            }
            TextButton(onClick = { model.rescanFolders() }, enabled = !busy) { Text("Eklenen klasörleri yenile") }
            OutlinedButton(onClick = { model.refresh(true) }, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("Bilgisayarımdaki filmleri getir") }
            Text("PC filmleri için bilgisayarın açık, telefonun aynı Wi-Fi üzerinde ve eşleştirilmiş olmalı.", color = Color.Gray, fontSize = 12.sp)
        }
        if (busy) item { LinearProgressIndicator(Modifier.fillMaxWidth()) }
        if (message.isNotBlank()) item { Text(message, color = Color.LightGray) }
        item { OutlinedTextField(value = query, onValueChange = { query = it }, label = { Text("Dosya adına göre ara") }, singleLine = true, modifier = Modifier.fillMaxWidth()) }
        if (films.isEmpty() && !busy) item { Text("Henüz film eklemedin. Telefonundan bir dosya veya film klasörü seç.", modifier = Modifier.padding(vertical = 24.dp), color = Color.Gray) }
        items(films.filter { it.title.contains(query, ignoreCase = true) }, key = { "${it.remote}-${it.id}" }) { film ->
            Card(onClick = { model.play(film) }, enabled = !busy, modifier = Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = Color(0xFF191919))) {
                Row(Modifier.padding(16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Icon(Icons.Default.PlayArrow, "Oynat", modifier = Modifier.size(32.dp))
                    Column(Modifier.weight(1f)) {
                        Text(film.title, maxLines = 2)
                        Text(if (film.remote) "Bilgisayarımdan · Wi-Fi" else "Bu telefonda", color = Color.Gray, fontSize = 12.sp)
                        if (film.durationMs > 0) {
                            LinearProgressIndicator(progress = { (film.positionMs.toFloat() / film.durationMs).coerceIn(0f, 1f) }, modifier = Modifier.fillMaxWidth().padding(top = 12.dp), color = Color(0xFFE50914))
                            Text(if (film.positionMs >= film.durationMs * .95) "İzlendi · Yeniden oynat" else "${film.positionMs / 60000}. dakikadan devam et", fontSize = 12.sp, color = Color.LightGray)
                        }
                    }
                }
            }
        }
    }
}

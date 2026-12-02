package com.salicinema.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Dns
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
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
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.salicinema.app.ui.MainViewModel
import com.salicinema.app.ui.theme.SaliBlue
import com.salicinema.app.ui.theme.SaliGreen
import com.salicinema.app.ui.theme.SaliMuted
import com.salicinema.app.ui.theme.SaliSurfaceRaised

@Composable
fun SettingsScreen(viewModel: MainViewModel) {
    val backendUrl by viewModel.backendUrl.collectAsState()
    var value by remember(backendUrl) { mutableStateOf(backendUrl) }
    var saved by remember { mutableStateOf(false) }

    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 18.dp, vertical = 18.dp)) {
        Text("SİSTEM", color = SaliGreen, fontSize = 10.sp, fontWeight = FontWeight.Black, letterSpacing = 2.sp)
        Text("Ayarlar", style = MaterialTheme.typography.headlineLarge, modifier = Modifier.padding(top = 7.dp))
        Text("Uygulama ve bağlantı tercihleri", color = SaliMuted, modifier = Modifier.padding(top = 4.dp))
        Spacer(Modifier.height(28.dp))

        Column(Modifier.fillMaxWidth().background(SaliSurfaceRaised, RoundedCornerShape(24.dp)).padding(20.dp)) {
            Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                androidx.compose.foundation.layout.Box(
                    Modifier.size(44.dp).background(SaliGreen.copy(alpha = 0.14f), RoundedCornerShape(14.dp)),
                    contentAlignment = androidx.compose.ui.Alignment.Center
                ) {
                    Icon(Icons.Default.Dns, contentDescription = null, tint = SaliGreen)
                }
                Column(Modifier.padding(start = 12.dp)) {
                    Text("SUNUCU BAĞLANTISI", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 0.7.sp)
                    Text("Yerel ağ", color = SaliGreen, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                }
            }
            Text(
                "Telefon, SALI Cinema sunucusuna aynı Wi-Fi ağı üzerinden bağlanır.",
                color = SaliMuted,
                fontSize = 13.sp,
                modifier = Modifier.padding(top = 16.dp, bottom = 16.dp)
            )
            OutlinedTextField(
                value = value,
                onValueChange = { saved = false; value = it },
                label = { Text("Backend adresi") },
                supportingText = { Text("Telefon: http://BILGISAYAR_IP:3001/\nEmulator: http://10.0.2.2:3001/") },
                leadingIcon = { Icon(Icons.Default.Dns, contentDescription = null) },
                singleLine = true,
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = SaliGreen,
                    unfocusedBorderColor = Color.White.copy(alpha = 0.16f)
                ),
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(Modifier.height(16.dp))
            Button(
                onClick = { viewModel.saveBackendUrl(value) { saved = true } },
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(18.dp),
                colors = ButtonDefaults.buttonColors(containerColor = SaliGreen, contentColor = Color.Black)
            ) {
                Text("Kaydet", fontWeight = FontWeight.ExtraBold)
            }
            if (saved) {
                Row(Modifier.padding(top = 14.dp), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                    Icon(Icons.Default.CheckCircle, contentDescription = null, tint = SaliGreen, modifier = Modifier.size(18.dp))
                    Text("Bağlantı adresi kaydedildi.", modifier = Modifier.padding(start = 7.dp), color = SaliGreen, fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}

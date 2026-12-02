package com.salicinema.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Dns
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.LinkOff
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Smartphone
import androidx.compose.material.icons.filled.SystemUpdate
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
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
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.text.input.KeyboardType
import com.salicinema.app.BuildConfig
import com.salicinema.app.ui.MainViewModel
import com.salicinema.app.ui.AndroidUpdateInstaller
import com.salicinema.app.ui.theme.SaliBlack
import com.salicinema.app.ui.theme.SaliGreen
import com.salicinema.app.ui.theme.SaliMuted
import com.salicinema.app.ui.theme.SaliSurfaceRaised
import kotlinx.coroutines.launch

@Composable
fun SettingsScreen(viewModel: MainViewModel) {
    val backendUrl by viewModel.backendUrl.collectAsState()
    val pairing by viewModel.pairing.collectAsState()
    val update by viewModel.androidUpdate.collectAsState()
    val context = LocalContext.current
    val coroutineScope = rememberCoroutineScope()
    var value by remember(backendUrl) { mutableStateOf(backendUrl) }
    var saved by remember { mutableStateOf(false) }
    var pairingCode by remember { mutableStateOf("") }
    var installStatus by remember { mutableStateOf("") }
    var installing by remember { mutableStateOf(false) }

    Column(
        Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    listOf(Color(0xFF181818), SaliBlack, SaliBlack)
                )
            )
            .verticalScroll(rememberScrollState())

            .padding(horizontal = 18.dp, vertical = 18.dp)
    ) {
        Text(
            "UYGULAMA",
            color = Color.White,
            fontSize = 10.sp,
            fontWeight = FontWeight.Black,
            letterSpacing = 2.sp
        )
        Text(
            "Ayarlar",
            style = MaterialTheme.typography.headlineLarge,
            modifier = Modifier.padding(top = 7.dp)
        )
        Text(
            "Bağlantı ve uygulama bilgileri",
            color = SaliMuted,
            modifier = Modifier.padding(top = 4.dp)
        )
        Spacer(Modifier.height(24.dp))

        SettingsCard {
            SettingsCardHeader(
                icon = Icons.Default.Dns,
                title = "SUNUCU BAĞLANTISI",
                subtitle = "Yerel backend",
                iconTint = Color.White
            )
            Text(
                "Telefon, SALI Cinema backend'ine aynı Wi-Fi ağı üzerinden bağlanır. Web arayüzü ile Android arayüzü birbirinden ayrıdır.",
                color = SaliMuted,
                fontSize = 13.sp,
                lineHeight = 19.sp,
                modifier = Modifier.padding(top = 16.dp, bottom = 16.dp)
            )
            OutlinedTextField(
                value = value,
                onValueChange = {
                    saved = false
                    value = it
                },
                label = { Text("Backend adresi") },
                supportingText = {
                    Text("Telefon: http://BILGISAYAR_IP:3210/\nEmülatör: http://10.0.2.2:3210/")
                },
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
                colors = ButtonDefaults.buttonColors(
                    containerColor = SaliGreen,
                    contentColor = Color.White
                )
            ) {
                Text("Bağlantı adresini kaydet", fontWeight = FontWeight.ExtraBold)
            }
            if (saved) {
                Row(
                    Modifier.padding(top = 14.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        Icons.Default.CheckCircle,
                        contentDescription = null,
                        tint = Color.White,
                        modifier = Modifier.size(18.dp)
                    )
                    Text(
                        "Adres kaydedildi. Katalog önbelleği yenilendi.",
                        modifier = Modifier.padding(start = 7.dp),
                        color = Color.White,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }
        }

        Spacer(Modifier.height(14.dp))

        SettingsCard {
            SettingsCardHeader(
                icon = Icons.Default.SystemUpdate,
                title = "GÜVENLİ GÜNCELLEME",
                subtitle = when {
                    update.available != null -> "${update.available?.androidVersion} hazır"
                    update.current -> "Uygulama güncel"
                    else -> "İmzalı paket doğrulaması"
                },
                iconTint = Color.White
            )
            Text(
                "Telefon güncellemeyi PC'den alır; dosya boyutu ve SHA-256 hash'i doğrulanmadan Android kurucusu açılmaz.",
                color = SaliMuted,
                fontSize = 13.sp,
                lineHeight = 19.sp,
                modifier = Modifier.padding(top = 15.dp, bottom = 14.dp)
            )
            Button(
                onClick = {
                    val release = update.available
                    if (release == null) {
                        viewModel.checkForAndroidUpdate()
                    } else {
                        installing = true
                        installStatus = "Güncelleme indiriliyor ve doğrulanıyor…"
                        coroutineScope.launch {
                            runCatching {
                                AndroidUpdateInstaller.downloadAndVerify(context, backendUrl, release)
                            }.onSuccess { uri ->
                                val launched = AndroidUpdateInstaller.launchInstaller(context, uri)
                                installStatus = if (launched) {
                                    "Paket doğrulandı. Android kurulum ekranı açıldı."
                                } else {
                                    "Bu kaynaktan kuruluma izin verip düğmeye tekrar bas."
                                }
                            }.onFailure { error ->
                                installStatus = error.message ?: "Güncelleme hazırlanamadı."
                            }
                            installing = false
                        }
                    }
                },
                enabled = !update.checking && !installing,
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(18.dp),
                colors = ButtonDefaults.buttonColors(containerColor = SaliGreen, contentColor = Color.White)
            ) {
                if (update.checking || installing) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(18.dp),
                        strokeWidth = 2.dp,
                        color = Color.White
                    )
                } else {
                    Icon(Icons.Default.SystemUpdate, contentDescription = null, modifier = Modifier.size(18.dp))
                }
                Text(
                    if (update.available != null) "  İndir, doğrula ve kur" else "  Güncellemeyi denetle",
                    fontWeight = FontWeight.ExtraBold
                )
            }
            val updateMessage = installStatus.ifBlank { update.error }
            if (updateMessage.isNotBlank()) {
                Text(
                    updateMessage,
                    color = if (update.error.isNotBlank()) Color(0xFFFF9A9A) else SaliGreen,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(top = 12.dp)
                )
            }
        }

        Spacer(Modifier.height(14.dp))

        SettingsCard {
            SettingsCardHeader(
                icon = Icons.Default.Smartphone,
                title = "CİHAZ EŞLEŞTİRME",
                subtitle = if (pairing.paired) "PC ile bağlı" else "Ortak izleme hafızası",
                iconTint = Color.White
            )
            Text(
                if (pairing.paired) {
                    "${pairing.deviceName.ifBlank { "Bu telefon" }} güvenli biçimde bağlı. Listem, izlenen bölümler ve kaldığın yer PC ile ortak tutuluyor."
                } else {
                    "PC uygulamasında soldaki telefon simgesini aç. Görünen 6 haneli kodu buraya gir."
                },
                color = SaliMuted,
                fontSize = 13.sp,
                lineHeight = 19.sp,
                modifier = Modifier.padding(top = 16.dp, bottom = 16.dp)
            )

            if (!pairing.paired) {
                OutlinedTextField(
                    value = pairingCode,
                    onValueChange = { pairingCode = it.filter(Char::isDigit).take(6) },
                    label = { Text("6 haneli PC kodu") },
                    placeholder = { Text("000 000") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = SaliGreen,
                        unfocusedBorderColor = Color.White.copy(alpha = 0.16f)
                    ),
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(12.dp))
                Button(
                    onClick = { viewModel.pairDevice(pairingCode) },
                    enabled = !pairing.loading && pairingCode.length == 6,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(18.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = SaliGreen, contentColor = Color.White)
                ) {
                    if (pairing.loading) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(18.dp),
                            strokeWidth = 2.dp,
                            color = Color.White
                        )
                    } else {
                        Icon(Icons.Default.Smartphone, contentDescription = null, modifier = Modifier.size(18.dp))
                    }
                    Text("  Telefonu bağla", fontWeight = FontWeight.ExtraBold)
                }
            } else {
                Row(horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(10.dp)) {
                    Button(
                        onClick = viewModel::refreshSharedState,
                        enabled = !pairing.loading,
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(18.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = SaliGreen, contentColor = Color.White)
                    ) {
                        Icon(Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
                        Text("  Şimdi eşitle", fontWeight = FontWeight.ExtraBold)
                    }
                    Button(
                        onClick = viewModel::disconnectDevice,
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(18.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = Color.White.copy(alpha = 0.08f),
                            contentColor = Color.White
                        )
                    ) {
                        Icon(Icons.Default.LinkOff, contentDescription = null, modifier = Modifier.size(18.dp))
                        Text("  Ayır", fontWeight = FontWeight.ExtraBold)
                    }
                }
            }

            if (pairing.message.isNotBlank()) {
                Text(
                    pairing.message,
                    color = Color.White,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(top = 12.dp)
                )
            }
            if (pairing.error.isNotBlank()) {
                Text(
                    pairing.error,
                    color = Color(0xFFFF9A9A),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(top = 12.dp)
                )
            }
        }

        Spacer(Modifier.height(14.dp))

        SettingsCard {
            SettingsCardHeader(
                icon = Icons.Default.Lock,
                title = "GİZLİLİK VE ANAHTARLAR",
                subtitle = "Backend tarafından korunur",
                iconTint = Color(0xFFC4B5FD)
            )
            Text(
                "TMDB ve Real-Debrid gibi servis anahtarları APK içine gömülmez. Android uygulaması işlemleri mevcut backend üzerinden yürütür.",
                color = SaliMuted,
                fontSize = 13.sp,
                lineHeight = 19.sp,
                modifier = Modifier.padding(top = 15.dp)
            )
        }

        Spacer(Modifier.height(14.dp))

        SettingsCard {
            SettingsCardHeader(
                icon = Icons.Default.Info,
                title = "UYGULAMA BİLGİSİ",
                subtitle = "Premium Android sürümü",
                iconTint = Color(0xFFC4B5FD)
            )
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 16.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Sürüm", color = SaliMuted, fontSize = 13.sp)
                Spacer(Modifier.weight(1f))
                Text(
                    BuildConfig.VERSION_NAME,
                    color = Color.White,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold
                )
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 12.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Arayüz", color = SaliMuted, fontSize = 13.sp)
                Spacer(Modifier.weight(1f))
                Text(
                    "Premium V3",
                    color = Color.White,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold
                )
            }
        }

        Spacer(Modifier.height(112.dp))
    }
}

@Composable
private fun SettingsCard(content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(SaliSurfaceRaised.copy(alpha = 0.94f), RoundedCornerShape(6.dp))
            .padding(20.dp),
        content = content
    )
}

@Composable
private fun SettingsCardHeader(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    title: String,
    subtitle: String,
    iconTint: Color
) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(
            Modifier
                .size(44.dp)
                .background(iconTint.copy(alpha = 0.14f), RoundedCornerShape(14.dp)),
            contentAlignment = Alignment.Center
        ) {
            Icon(icon, contentDescription = null, tint = iconTint)
        }
        Column(Modifier.padding(start = 12.dp)) {
            Text(
                title,
                color = Color.White,
                fontSize = 13.sp,
                fontWeight = FontWeight.ExtraBold,
                letterSpacing = 0.7.sp
            )
            Text(
                subtitle,
                color = iconTint,
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold
            )
        }
    }
}

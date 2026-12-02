package com.salicinema.app.ui

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.content.FileProvider
import com.salicinema.app.BuildConfig
import com.salicinema.app.data.MobileReleaseResponse
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

object AndroidUpdateInstaller {
    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(5, TimeUnit.MINUTES)
        .callTimeout(10, TimeUnit.MINUTES)
        .build()

    suspend fun downloadAndVerify(
        context: Context,
        backendUrl: String,
        release: MobileReleaseResponse
    ): Uri = withContext(Dispatchers.IO) {
        require(release.androidPackage == BuildConfig.APPLICATION_ID) { "APK paket adı uyuşmuyor." }
        require(release.bytes in 5_000_000L..300_000_000L) { "APK boyutu güvenli aralıkta değil." }
        require(release.sha256.matches(Regex("[a-fA-F0-9]{64}"))) { "APK hash bilgisi geçersiz." }
        val downloadUrl = when {
            release.downloadUrl.startsWith("http://") || release.downloadUrl.startsWith("https://") -> release.downloadUrl
            else -> backendUrl.trimEnd('/') + "/" + release.downloadUrl.trimStart('/')
        }
        val updateDirectory = File(context.cacheDir, "updates").apply { mkdirs() }
        val temporary = File(updateDirectory, "${release.androidVersionCode}.apk.part")
        val destination = File(updateDirectory, "Sali-Cinema-${release.androidVersion}.apk")
        val request = Request.Builder().url(downloadUrl).get().build()
        client.newCall(request).execute().use { response ->
            check(response.isSuccessful) { "APK indirilemedi (${response.code})." }
            val body = requireNotNull(response.body) { "APK yanıtı boş." }
            val digest = MessageDigest.getInstance("SHA-256")
            var total = 0L
            temporary.outputStream().buffered().use { output ->
                body.byteStream().use { input ->
                    val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        total += read
                        check(total <= 300_000_000L) { "APK beklenenden büyük." }
                        digest.update(buffer, 0, read)
                        output.write(buffer, 0, read)
                    }
                }
            }
            check(total == release.bytes) { "APK boyutu manifestle uyuşmuyor." }
            val actual = digest.digest().joinToString("") { "%02x".format(it) }
            check(actual.equals(release.sha256, ignoreCase = true)) { "APK hash doğrulaması başarısız." }
        }
        if (destination.exists()) destination.delete()
        check(temporary.renameTo(destination)) { "Doğrulanan APK hazırlanamadı." }
        FileProvider.getUriForFile(context, "${BuildConfig.APPLICATION_ID}.updates", destination)
    }

    fun launchInstaller(context: Context, apkUri: Uri): Boolean {
        if (!context.packageManager.canRequestPackageInstalls()) {
            context.startActivity(
                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES).apply {
                    data = Uri.parse("package:${BuildConfig.APPLICATION_ID}")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
            )
            return false
        }
        context.startActivity(
            Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(apkUri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
        )
        return true
    }
}

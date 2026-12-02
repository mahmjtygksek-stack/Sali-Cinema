package com.salicinema.app.player

import android.content.Context
import android.net.Uri
import android.os.Build
import com.salicinema.app.BuildConfig
import com.salicinema.app.data.PlaybackMedia
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit

data class PendingPlaybackDiagnostic(
    val kind: String,
    val targetMs: Long,
    val startedAtElapsedMs: Long
)

object PlaybackDiagnostics {
    private const val MAX_LOCAL_BYTES = 1024 * 1024L
    private const val KEEP_LOCAL_BYTES = 512 * 1024
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val client = OkHttpClient.Builder()
        .connectTimeout(3, TimeUnit.SECONDS)
        .readTimeout(4, TimeUnit.SECONDS)
        .writeTimeout(4, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()
    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()
    private val fileLock = Any()

    fun record(
        context: Context,
        media: PlaybackMedia,
        event: String,
        positionMs: Long,
        durationMs: Long,
        path: PlaybackPath,
        details: Map<String, Any?> = emptyMap()
    ) {
        val payload = JSONObject().apply {
            put("timestamp", System.currentTimeMillis())
            put("platform", "android")
            put("appVersion", BuildConfig.VERSION_NAME)
            put("device", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
            put("sdk", Build.VERSION.SDK_INT)
            put("event", event.take(80))
            put("mediaKey", media.mediaKey.take(180))
            put("sessionId", media.sessionId.take(180))
            put("title", media.title.take(240))
            put("positionMs", positionMs.coerceAtLeast(0L))
            put("durationMs", durationMs.coerceAtLeast(0L))
            put("playbackPath", path.name)
            put("details", JSONObject(details.filterValues { it != null }))
        }
        val line = payload.toString()
        val applicationContext = context.applicationContext
        scope.launch {
            appendLocal(applicationContext, line)
            upload(media.streamUrl, media.authorizationToken, line)
        }
    }

    fun localReportFile(context: Context): File = File(
        File(context.applicationContext.filesDir, "diagnostics").apply { mkdirs() },
        "playback-events.jsonl"
    )

    private fun appendLocal(context: Context, line: String) {
        synchronized(fileLock) {
            val report = localReportFile(context)
            if (report.exists() && report.length() > MAX_LOCAL_BYTES) {
                val bytes = report.readBytes()
                report.writeBytes(bytes.copyOfRange((bytes.size - KEEP_LOCAL_BYTES).coerceAtLeast(0), bytes.size))
            }
            report.appendText(line + "\n", Charsets.UTF_8)
        }
    }

    private fun upload(streamUrl: String, authorizationToken: String, line: String) {
        val streamUri = runCatching { Uri.parse(streamUrl) }.getOrNull() ?: return
        val scheme = streamUri.scheme?.takeIf { it == "http" || it == "https" } ?: return
        val authority = streamUri.encodedAuthority?.takeIf { it.isNotBlank() } ?: return
        val endpoint = "$scheme://$authority/api/mobile/playback-diagnostics"
        val requestBuilder = Request.Builder()
            .url(endpoint)
            .post(line.toRequestBody(jsonMediaType))
        if (authorizationToken.isNotBlank()) {
            requestBuilder.header("Authorization", "Bearer $authorizationToken")
        }
        val request = requestBuilder.build()
        client.newCall(request).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) = Unit
            override fun onResponse(call: Call, response: Response) {
                response.close()
            }
        })
    }
}

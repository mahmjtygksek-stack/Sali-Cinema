package com.salicinema.app.data

import com.salicinema.app.BuildConfig
import com.google.gson.Gson
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Request
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.HttpException
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import java.util.concurrent.TimeUnit
import java.net.Inet4Address
import java.net.NetworkInterface

class SaliRepository {
    companion object {
        const val REQUIRED_BACKEND_CONTRACT = 4
    }

    private val gson = Gson()
    private var cachedBaseUrl = ""
    private var cachedApi: SaliApi? = null
    @Volatile private var deviceToken = ""

    fun setDeviceToken(value: String) {
        deviceToken = value.trim()
    }

    private fun api(baseUrl: String): SaliApi {
        val normalized = baseUrl.trimEnd('/') + "/"
        if (cachedApi != null && cachedBaseUrl == normalized) return cachedApi!!

        val logging = HttpLoggingInterceptor().apply { level = HttpLoggingInterceptor.Level.BASIC }
        val client = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(90, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .addInterceptor { chain ->
                val original = chain.request()
                val token = deviceToken
                val request = if (
                    token.isNotBlank() && original.url.encodedPath != "/api/pairing/claim"
                ) {
                    original.newBuilder()
                        .header("Authorization", "Bearer $token")
                        .build()
                } else original
                chain.proceed(request)
            }
            .apply { if (BuildConfig.DEBUG) addInterceptor(logging) }
            .build()
        return Retrofit.Builder()
            .baseUrl(normalized)
            .client(client)
            .addConverterFactory(GsonConverterFactory.create(gson))
            .build()
            .create(SaliApi::class.java)
            .also {
                cachedBaseUrl = normalized
                cachedApi = it
            }
    }

    suspend fun deviceFilms(baseUrl: String) = api(baseUrl).deviceFilms()
    suspend fun playDeviceFilm(baseUrl: String, id: String) = api(baseUrl).playDeviceFilm(id)
    suspend fun deviceFilmProgress(baseUrl: String, id: String, progress: com.salicinema.app.ui.DeviceFilmProgress) { api(baseUrl).deviceFilmProgress(id, progress).close() }
    suspend fun home(baseUrl: String) = api(baseUrl).home()
    suspend fun systemProfile(baseUrl: String) = api(baseUrl).systemProfile()

    suspend fun discoverLocalBackend(): String? = coroutineScope {
        val localAddresses = runCatching {
            NetworkInterface.getNetworkInterfaces().toList()
                .flatMap { it.inetAddresses.toList() }
                .filterIsInstance<Inet4Address>()
                .filter { it.isSiteLocalAddress && !it.isLoopbackAddress }
                .map { it.hostAddress.orEmpty() }
        }.getOrDefault(emptyList())

        val hosts = localAddresses.flatMap { localAddress ->
            val parts = localAddress.split('.')
            if (parts.size != 4) return@flatMap emptyList()
            val prefix = parts.take(3).joinToString(".")
            val own = parts.last().toIntOrNull() ?: return@flatMap emptyList()
            buildList {
                for (distance in 1..12) {
                    listOf(own + distance, own - distance)
                        .filter { it in 1..254 }
                        .forEach { add("$prefix.$it") }
                }
                add("$prefix.1")
                (2..254).filter { it != own }.forEach { add("$prefix.$it") }
            }
        }.distinct()

        if (hosts.isEmpty()) return@coroutineScope null

        val discoveryClient = OkHttpClient.Builder()
            .connectTimeout(350, TimeUnit.MILLISECONDS)
            .readTimeout(700, TimeUnit.MILLISECONDS)
            .callTimeout(1, TimeUnit.SECONDS)
            .build()

        for (group in hosts.chunked(32)) {
            val matches = group.map { host ->
                async(Dispatchers.IO) {
                    val baseUrl = "http://$host:3210/"
                    val request = Request.Builder()
                        .url("${baseUrl}api/system/profile")
                        .get()
                        .build()
                    runCatching {
                        discoveryClient.newCall(request).execute().use { response ->
                            if (!response.isSuccessful) return@use null
                            val body = response.body?.string().orEmpty()
                            if (body.contains("\"service\":\"sali-cinema\"") &&
                                body.contains("\"contractVersion\":4")) baseUrl else null
                        }
                    }.getOrNull()
                }
            }.awaitAll().firstOrNull { !it.isNullOrBlank() }
            if (!matches.isNullOrBlank()) return@coroutineScope matches
        }
        null
    }
    suspend fun claimPairing(baseUrl: String, request: PairingClaimRequest) = api(baseUrl).claimPairing(request)
    suspend fun revokePairing(baseUrl: String, deviceId: String) = api(baseUrl).revokePairing(deviceId)
    suspend fun syncState(baseUrl: String, token: String) = api(baseUrl).syncState("Bearer $token")
    suspend fun mobileRelease(baseUrl: String) = api(baseUrl).mobileRelease()
    suspend fun mergeSync(baseUrl: String, token: String, operation: SharedSyncOperation) =
        api(baseUrl).mergeSync(
            "Bearer $token",
            SyncMergeRequest(
                clientId = operation.clientId,
                operationId = operation.operationId,
                baseRevision = operation.baseRevision,
                patch = operation.patch
            )
        )
    suspend fun detail(baseUrl: String, type: String, id: Int) = api(baseUrl).detail(type, id)
    suspend fun season(baseUrl: String, id: Int, season: Int) = api(baseUrl).season(id, season)
    suspend fun search(baseUrl: String, query: String) = api(baseUrl).search(query)

    suspend fun findSource(baseUrl: String, request: SourceRequest): SourceResponse = withContext(Dispatchers.IO) {
        try {
            api(baseUrl).findSource(request)
        } catch (error: HttpException) {
            val raw = error.response()?.errorBody()?.string().orEmpty()
            runCatching { gson.fromJson(raw, SourceResponse::class.java) }.getOrNull()
                ?: SourceResponse(error = raw.ifBlank { "Kaynak bulunamadi (${error.code()})." })
        }
    }

    suspend fun resolveSource(baseUrl: String, request: ResolveRequest): SourceResponse = withContext(Dispatchers.IO) {
        try {
            api(baseUrl).resolveSource(request)
        } catch (error: HttpException) {
            val raw = error.response()?.errorBody()?.string().orEmpty()
            runCatching { gson.fromJson(raw, SourceResponse::class.java) }.getOrNull()
                ?: SourceResponse(error = raw.ifBlank { "Kaynak cozumlenemedi (${error.code()})." })
        }
    }

    suspend fun prefetch(
        baseUrl: String,
        sessionId: String,
        startSeconds: Double = 0.0,
        targetSeconds: Double = 8.0
    ): PrefetchResponse? = withContext(Dispatchers.IO) {
        runCatching {
            api(baseUrl).prefetch(
                sessionId,
                PrefetchRequest(startSeconds = startSeconds, targetSeconds = targetSeconds)
            )
        }.getOrNull()
    }

    suspend fun segmentPlayback(
        baseUrl: String,
        sessionId: String,
        startSeconds: Double,
        audioStreamIndex: Int?,
        operationKind: String
    ): SegmentPlaybackResponse = withContext(Dispatchers.IO) {
        try {
            api(baseUrl).segmentPlayback(
                sessionId,
                SegmentPlaybackRequest(
                    start = startSeconds.coerceAtLeast(0.0),
                    audioStreamIndex = audioStreamIndex,
                    operationKind = operationKind
                )
            )
        } catch (error: HttpException) {
            val raw = error.response()?.errorBody()?.string().orEmpty()
            runCatching { gson.fromJson(raw, SegmentPlaybackResponse::class.java) }.getOrNull()
                ?: SegmentPlaybackResponse(error = raw.ifBlank { "Segmentli oynatma hazirlanamadi (${error.code()})." })
        }
    }

    suspend fun stopSegmentPlayback(baseUrl: String, playbackId: String) = withContext(Dispatchers.IO) {
        if (playbackId.isBlank()) return@withContext
        runCatching { api(baseUrl).stopSegmentPlayback(playbackId) }
    }

    suspend fun aiSubtitle(baseUrl: String, title: String, season: Int, episode: Int): AiAvailability? =
        runCatching { api(baseUrl).aiSubtitle(titleSlug(title), season, episode) }.getOrNull()

    suspend fun embeddedSubtitles(baseUrl: String, sessionId: String): List<EmbeddedSubtitleTrack> =
        runCatching { api(baseUrl).embeddedSubtitles(sessionId).tracks }.getOrDefault(emptyList())

    suspend fun embeddedAudioTracks(baseUrl: String, sessionId: String): List<EmbeddedAudioTrack> =
        runCatching { api(baseUrl).embeddedAudioTracks(sessionId).tracks }.getOrDefault(emptyList())

    suspend fun subtitleCatalog(baseUrl: String, request: SubtitleCatalogRequest): List<CatalogSubtitleTrack> =
        runCatching { api(baseUrl).subtitleCatalog(request).cachedTracks }.getOrDefault(emptyList())

    suspend fun saveSubtitle(baseUrl: String, request: SubtitleCacheRequest): CatalogSubtitleTrack =
        withContext(Dispatchers.IO) { api(baseUrl).saveSubtitle(request).track }

    fun absoluteUrl(baseUrl: String, path: String?): String? {
        if (path.isNullOrBlank()) return null
        if (path.startsWith("http://") || path.startsWith("https://")) return path
        return baseUrl.trimEnd('/') + "/" + path.trimStart('/')
    }

    fun titleSlug(input: String): String = input
        .lowercase()
        .replace("&", " and ")
        .replace(Regex("[^a-z0-9_-]+"), "_")
        .trim('_')
}

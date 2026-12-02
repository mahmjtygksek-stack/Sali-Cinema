package com.salicinema.app.data

import com.google.gson.Gson
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.HttpException
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import java.util.concurrent.TimeUnit

class SaliRepository {
    private val gson = Gson()
    private var cachedBaseUrl = ""
    private var cachedApi: SaliApi? = null

    private fun api(baseUrl: String): SaliApi {
        val normalized = baseUrl.trimEnd('/') + "/"
        if (cachedApi != null && cachedBaseUrl == normalized) return cachedApi!!

        val logging = HttpLoggingInterceptor().apply { level = HttpLoggingInterceptor.Level.BASIC }
        val client = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(90, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .addInterceptor(logging)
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

    suspend fun home(baseUrl: String) = api(baseUrl).home()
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

    suspend fun aiSubtitle(baseUrl: String, title: String, season: Int, episode: Int): AiAvailability? =
        runCatching { api(baseUrl).aiSubtitle(titleSlug(title), season, episode) }.getOrNull()

    suspend fun embeddedSubtitles(baseUrl: String, sessionId: String): List<EmbeddedSubtitleTrack> =
        runCatching { api(baseUrl).embeddedSubtitles(sessionId).tracks }.getOrDefault(emptyList())

    suspend fun subtitleCatalog(baseUrl: String, request: SubtitleCatalogRequest): List<CatalogSubtitleTrack> =
        runCatching { api(baseUrl).subtitleCatalog(request).cachedTracks }.getOrDefault(emptyList())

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

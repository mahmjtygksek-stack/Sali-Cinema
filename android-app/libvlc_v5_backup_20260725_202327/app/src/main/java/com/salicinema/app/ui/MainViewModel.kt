package com.salicinema.app.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.salicinema.app.data.BackendStore
import com.salicinema.app.data.CatalogItem
import com.salicinema.app.data.ContinueWatchingItem
import com.salicinema.app.data.EpisodeItem
import com.salicinema.app.data.HomeResponse
import com.salicinema.app.data.MediaDetail
import com.salicinema.app.data.PlaybackMedia
import com.salicinema.app.data.PlaybackSubtitleTrack
import com.salicinema.app.data.ResolveRequest
import com.salicinema.app.data.SaliRepository
import com.salicinema.app.data.SeasonDetail
import com.salicinema.app.data.SourceRequest
import com.salicinema.app.data.SourceResponse
import com.salicinema.app.data.SubtitleCatalogRequest
import com.salicinema.app.data.WatchedEpisode
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

sealed interface LoadState<out T> {
    data object Idle : LoadState<Nothing>
    data object Loading : LoadState<Nothing>
    data class Ready<T>(val value: T) : LoadState<T>
    data class Failed(val message: String) : LoadState<Nothing>
}

data class SourceContext(
    val item: MediaDetail,
    val episode: EpisodeItem? = null,
    val seasonNumber: Int? = null
)

class MainViewModel(application: Application) : AndroidViewModel(application) {
    private val store = BackendStore(application)
    private val repository = SaliRepository()

    val backendUrl = store.backendUrl.stateIn(
        viewModelScope,
        SharingStarted.Eagerly,
        BackendStore.DEFAULT_BACKEND_URL
    )

    val continueWatching = store.continueWatching.stateIn(
        viewModelScope,
        SharingStarted.Eagerly,
        emptyList()
    )

    val watchedEpisodes = store.watchedEpisodes.stateIn(
        viewModelScope,
        SharingStarted.Eagerly,
        emptyList()
    )

    val recentSearches = store.recentSearches.stateIn(
        viewModelScope,
        SharingStarted.Eagerly,
        emptyList()
    )

    private val _home = MutableStateFlow<LoadState<HomeResponse>>(LoadState.Idle)
    val home: StateFlow<LoadState<HomeResponse>> = _home.asStateFlow()

    private val _detail = MutableStateFlow<LoadState<MediaDetail>>(LoadState.Idle)
    val detail: StateFlow<LoadState<MediaDetail>> = _detail.asStateFlow()

    private val _season = MutableStateFlow<LoadState<SeasonDetail>>(LoadState.Idle)
    val season: StateFlow<LoadState<SeasonDetail>> = _season.asStateFlow()

    private val _search = MutableStateFlow<LoadState<List<CatalogItem>>>(LoadState.Idle)
    val search: StateFlow<LoadState<List<CatalogItem>>> = _search.asStateFlow()

    private val _source = MutableStateFlow<LoadState<SourceResponse>>(LoadState.Idle)
    val source: StateFlow<LoadState<SourceResponse>> = _source.asStateFlow()

    private val _sourceContext = MutableStateFlow<SourceContext?>(null)
    val sourceContext: StateFlow<SourceContext?> = _sourceContext.asStateFlow()

    private val _playback = MutableStateFlow<PlaybackMedia?>(null)
    val playback: StateFlow<PlaybackMedia?> = _playback.asStateFlow()
    private var pendingResumePositionMs: Long? = null

    private var homeCache: HomeResponse? = null
    private val detailCache = linkedMapOf<Pair<String, Int>, MediaDetail>()
    private val seasonCache = linkedMapOf<Pair<Int, Int>, SeasonDetail>()
    private val searchCache = linkedMapOf<String, List<CatalogItem>>()
    private var activeDetailKey: Pair<String, Int>? = null
    private var activeSeasonKey: Pair<Int, Int>? = null
    private var loadingDetailKey: Pair<String, Int>? = null
    private var loadingSeasonKey: Pair<Int, Int>? = null
    private var searchRequestId: Long = 0L

    fun loadHome() {
        homeCache?.let {
            _home.value = LoadState.Ready(it)
            return
        }
        if (_home.value is LoadState.Loading) return
        viewModelScope.launch {
            _home.value = LoadState.Loading
            val savedBackendUrl = store.getBackendUrl()
            _home.value = runCatching { repository.home(savedBackendUrl) }
                .fold(
                    onSuccess = {
                        if (it.ok) {
                            homeCache = it
                            LoadState.Ready(it)
                        } else {
                            LoadState.Failed(it.error ?: "Katalog yuklenemedi.")
                        }
                    },
                    onFailure = { LoadState.Failed(networkMessage(it)) }
                )
        }
    }

    fun loadDetail(type: String, id: Int) {
        val key = type to id
        activeDetailKey = key
        detailCache[key]?.let {
            _detail.value = LoadState.Ready(it)
            return
        }
        if (loadingDetailKey == key && _detail.value is LoadState.Loading) return
        loadingDetailKey = key
        viewModelScope.launch {
            _detail.value = LoadState.Loading
            val savedBackendUrl = store.getBackendUrl()
            val result = runCatching { repository.detail(savedBackendUrl, type, id) }
                .fold(
                    onSuccess = { response ->
                        response.item?.let { item ->
                            detailCache[key] = item
                            while (detailCache.size > 20) detailCache.remove(detailCache.keys.first())
                            LoadState.Ready(item)
                        } ?: LoadState.Failed(response.error ?: "Detay bulunamadi.")
                    },
                    onFailure = { LoadState.Failed(networkMessage(it)) }
                )
            if (activeDetailKey == key) _detail.value = result
            if (loadingDetailKey == key) loadingDetailKey = null
        }
    }

    fun loadSeason(showId: Int, number: Int) {
        val key = showId to number
        activeSeasonKey = key
        seasonCache[key]?.let {
            _season.value = LoadState.Ready(it)
            return
        }
        if (loadingSeasonKey == key && _season.value is LoadState.Loading) return
        loadingSeasonKey = key
        viewModelScope.launch {
            _season.value = LoadState.Loading
            val savedBackendUrl = store.getBackendUrl()
            val result = runCatching { repository.season(savedBackendUrl, showId, number) }
                .fold(
                    onSuccess = { response ->
                        response.season?.let { season ->
                            seasonCache[key] = season
                            while (seasonCache.size > 30) seasonCache.remove(seasonCache.keys.first())
                            LoadState.Ready(season)
                        } ?: LoadState.Failed(response.error ?: "Sezon bulunamadi.")
                    },
                    onFailure = { LoadState.Failed(networkMessage(it)) }
                )
            if (activeSeasonKey == key) _season.value = result
            if (loadingSeasonKey == key) loadingSeasonKey = null
        }
    }

    fun search(query: String) {
        val normalized = query.trim()
        if (normalized.length < 2) {
            searchRequestId++
            _search.value = LoadState.Idle
            return
        }
        val cacheKey = normalized.lowercase()
        searchCache[cacheKey]?.let {
            _search.value = LoadState.Ready(it)
            return
        }
        val requestId = ++searchRequestId
        viewModelScope.launch {
            _search.value = LoadState.Loading
            val savedBackendUrl = store.getBackendUrl()
            val result = runCatching { repository.search(savedBackendUrl, normalized) }
                .fold(
                    onSuccess = {
                        if (it.ok) {
                            searchCache[cacheKey] = it.items
                            while (searchCache.size > 25) searchCache.remove(searchCache.keys.first())
                            store.addRecentSearch(normalized)
                            LoadState.Ready(it.items)
                        } else {
                            LoadState.Failed(it.error ?: "Arama yapilamadi.")
                        }
                    },
                    onFailure = { LoadState.Failed(networkMessage(it)) }
                )
            if (requestId == searchRequestId) _search.value = result
        }
    }

    fun openSource(item: MediaDetail, seasonNumber: Int? = null, episode: EpisodeItem? = null) {
        _sourceContext.value = SourceContext(item, episode, seasonNumber)
        _source.value = LoadState.Idle
        findSource()
    }

    fun findSource() {
        val context = _sourceContext.value ?: return
        viewModelScope.launch {
            _source.value = LoadState.Loading
            val request = sourceRequest(context)
            val response = repository.findSource(store.getBackendUrl(), request)
            _source.value = if (!response.streamUrl.isNullOrBlank()) {
                LoadState.Ready(response)
            } else {
                LoadState.Ready(response.copy(error = response.error ?: "Hazir kaynak bulunamadi."))
            }
        }
    }

    fun resolveManual(link: String) {
        val context = _sourceContext.value ?: return
        if (link.isBlank()) return
        viewModelScope.launch {
            _source.value = LoadState.Loading
            val request = sourceRequest(context)
            val response = repository.resolveSource(
                store.getBackendUrl(),
                ResolveRequest(
                    link = link.trim(),
                    mediaKey = request.mediaKey,
                    title = request.title,
                    originalTitle = request.originalTitle,
                    year = request.year,
                    type = request.type,
                    seasonNumber = request.seasonNumber,
                    episodeNumber = request.episodeNumber
                )
            )
            _source.value = LoadState.Ready(response.copy(error = response.error ?: if (response.streamUrl == null) "Kaynak cozumlenemedi." else null))
        }
    }

    fun play(response: SourceResponse) {
        val context = _sourceContext.value ?: return
        val streamPath = response.streamUrl ?: response.transcodeAudioUrl ?: return
        val isTranscodedAudio = response.transcodeAudioUrl != null && streamPath == response.transcodeAudioUrl
        val runtimeMinutes = context.episode?.runtimeMinutes?.takeIf { it > 0 }
            ?: context.item.runtimeMinutes.takeIf { it > 0 }
            ?: 0
        viewModelScope.launch {
            val savedBackendUrl = store.getBackendUrl()
            val mediaRequest = sourceRequest(context)
            val knownDurationMs = runtimeMinutes * 60_000L
            val requestedResumeMs = pendingResumePositionMs
                ?: store.getContinueWatching(mediaRequest.mediaKey)?.progressMs
                ?: 0L
            pendingResumePositionMs = null
            val resumePositionMs = requestedResumeMs
                .coerceAtLeast(0L)
                .takeIf { knownDurationMs <= 0L || it < knownDurationMs * 95L / 100L }
                ?: 0L
            val sessionId = Regex("/api/real-debrid/(?:stream|transcode-audio)/([^/?#]+)")
                .find(streamPath)
                ?.groupValues
                ?.getOrNull(1)
            val ai = if (context.episode != null && context.seasonNumber != null) {
                repository.aiSubtitle(
                    savedBackendUrl,
                    context.item.originalTitle.ifBlank { context.item.title },
                    context.seasonNumber,
                    context.episode.number
                )
            } else null
            val embeddedTracks = sessionId
                ?.let { repository.embeddedSubtitles(savedBackendUrl, it) }
                .orEmpty()
                .filter { it.supported }
                .map { track ->
                    PlaybackSubtitleTrack(
                        id = track.id.ifBlank { "embedded-${track.streamIndex}" },
                        label = track.label.ifBlank { "AltyazÄ± ${track.streamIndex}" },
                        language = track.language.ifBlank { "und" },
                        url = repository.absoluteUrl(
                            savedBackendUrl,
                            "/api/real-debrid/subtitles/$sessionId/${track.streamIndex}.vtt"
                        ).orEmpty()
                    )
                }
            val catalogTracks = repository.subtitleCatalog(
                savedBackendUrl,
                SubtitleCatalogRequest(
                    mediaKey = "tmdb-${context.item.type}-${context.item.id}",
                    type = mediaRequest.type,
                    tmdbId = context.item.id,
                    title = context.item.title,
                    originalTitle = context.item.originalTitle,
                    year = context.item.year,
                    seasonNumber = context.seasonNumber,
                    episodeNumber = context.episode?.number,
                    filename = response.filename.orEmpty(),
                    filesize = response.filesize ?: 0L,
                    sessionId = sessionId
                )
            ).mapNotNull { track ->
                val absoluteUrl = repository.absoluteUrl(savedBackendUrl, track.url)
                    ?.takeIf { it.isNotBlank() }
                    ?: return@mapNotNull null
                val vttUrl = absoluteUrl + if (absoluteUrl.contains('?')) "&format=vtt" else "?format=vtt"
                PlaybackSubtitleTrack(
                    id = track.id.ifBlank { "catalog-${track.url.hashCode()}" },
                    label = track.label.ifBlank { if (track.language == "tr") "TÃ¼rkÃ§e" else "AltyazÄ±" },
                    language = track.language.ifBlank { "und" },
                    url = vttUrl
                )
            }.sortedByDescending { it.language.equals("tr", ignoreCase = true) }
            val aiVttUrl = repository.absoluteUrl(savedBackendUrl, ai?.vtt_url)
            val subtitleTracks = buildList {
                addAll(catalogTracks)
                if (!aiVttUrl.isNullOrBlank()) {
                    add(
                        PlaybackSubtitleTrack(
                            id = "ai-tr",
                            label = "AI TÃ¼rkÃ§e AltyazÄ±",
                            language = "tr",
                            url = aiVttUrl
                        )
                    )
                }
                addAll(embeddedTracks.filter { it.url.isNotBlank() })
            }.distinctBy { it.url }
            _playback.value = PlaybackMedia(
                title = context.episode?.let { "${context.item.title} - S${context.seasonNumber.toString().padStart(2, '0')}E${it.number.toString().padStart(2, '0')} - ${it.name}" }
                    ?: context.item.title,
                subtitle = response.filename.orEmpty(),
                streamUrl = repository.absoluteUrl(savedBackendUrl, streamPath) ?: return@launch,
                aiVttUrl = aiVttUrl,
                subtitleTracks = subtitleTracks,
                year = context.item.year,
                durationMs = knownDurationMs,
                isTranscodedAudio = isTranscodedAudio,
                mediaKey = mediaRequest.mediaKey,
                catalogTitle = context.item.title,
                tmdbId = context.item.id,
                mediaType = context.item.type,
                originalTitle = context.item.originalTitle,
                posterUrl = context.episode?.stillUrl?.ifBlank { context.item.posterUrl } ?: context.item.posterUrl,
                backdropUrl = context.item.heroBackdropUrl.ifBlank { context.item.backdropUrl },
                seasonNumber = context.seasonNumber,
                episodeNumber = context.episode?.number,
                episodeName = context.episode?.name.orEmpty(),
                resumePositionMs = resumePositionMs
            )
        }
    }

    fun savePlaybackProgress(media: PlaybackMedia, positionMs: Long, reportedDurationMs: Long) {
        if (media.mediaKey.isBlank() || positionMs < 15_000L) return
        val durationMs = maxOf(reportedDurationMs, media.durationMs)
        viewModelScope.launch {
            val finished = durationMs > 0L && (
                positionMs >= durationMs * 95L / 100L || durationMs - positionMs <= 60_000L
            )
            if (finished) {
                store.removeContinueWatching(media.mediaKey)
                val seasonNumber = media.seasonNumber
                val episodeNumber = media.episodeNumber
                if (seasonNumber != null && episodeNumber != null) {
                    store.markEpisodeWatched(
                        WatchedEpisode(
                            mediaKey = media.mediaKey,
                            tmdbId = media.tmdbId,
                            seasonNumber = seasonNumber,
                            episodeNumber = episodeNumber,
                            watchedAt = System.currentTimeMillis()
                        )
                    )
                }
                return@launch
            }

            store.upsertContinueWatching(
                ContinueWatchingItem(
                    mediaKey = media.mediaKey,
                    tmdbId = media.tmdbId,
                    type = media.mediaType,
                    title = media.catalogTitle.ifBlank { media.title },
                    originalTitle = media.originalTitle,
                    year = media.year,
                    posterUrl = media.posterUrl,
                    backdropUrl = media.backdropUrl,
                    seasonNumber = media.seasonNumber,
                    episodeNumber = media.episodeNumber,
                    episodeName = media.episodeName,
                    runtimeMinutes = (durationMs / 60_000L).toInt(),
                    progressMs = positionMs.coerceAtLeast(0L),
                    durationMs = durationMs,
                    updatedAt = System.currentTimeMillis()
                )
            )
        }
    }

    fun resumeContinueWatching(
        saved: ContinueWatchingItem,
        onPlayer: () -> Unit,
        onSourceFallback: () -> Unit
    ) {
        val item = MediaDetail(
            id = saved.tmdbId,
            type = saved.type,
            title = saved.title,
            originalTitle = saved.originalTitle,
            year = saved.year,
            posterUrl = saved.posterUrl,
            backdropUrl = saved.backdropUrl,
            heroBackdropUrl = saved.backdropUrl,
            runtimeMinutes = saved.runtimeMinutes
        )
        val episode = saved.episodeNumber?.let { number ->
            EpisodeItem(
                number = number,
                name = saved.episodeName,
                runtimeMinutes = saved.runtimeMinutes,
                stillUrl = saved.posterUrl
            )
        }
        val context = SourceContext(item, episode, saved.seasonNumber)
        _sourceContext.value = context
        _source.value = LoadState.Loading
        pendingResumePositionMs = saved.progressMs

        viewModelScope.launch {
            val response = repository.findSource(store.getBackendUrl(), sourceRequest(context))
            _source.value = LoadState.Ready(
                response.copy(error = response.error ?: if (response.streamUrl == null) "HazÄ±r kaynak bulunamadÄ±." else null)
            )
            if (!response.streamUrl.isNullOrBlank()) {
                play(response)
                onPlayer()
            } else {
                pendingResumePositionMs = null
                onSourceFallback()
            }
        }
    }

    fun removeContinueWatching(mediaKey: String) {
        viewModelScope.launch { store.removeContinueWatching(mediaKey) }
    }

    fun clearRecentSearches() {
        viewModelScope.launch { store.clearRecentSearches() }
    }

    fun clearPlayback() {
        _playback.value = null
    }

    fun saveBackendUrl(value: String, onSaved: () -> Unit = {}) {
        viewModelScope.launch {
            store.setBackendUrl(value)
            homeCache = null
            detailCache.clear()
            seasonCache.clear()
            searchCache.clear()
            activeDetailKey = null
            activeSeasonKey = null
            loadingDetailKey = null
            loadingSeasonKey = null
            _home.value = LoadState.Idle
            _detail.value = LoadState.Idle
            _season.value = LoadState.Idle
            _search.value = LoadState.Idle
            onSaved()
        }
    }

    private fun sourceRequest(context: SourceContext): SourceRequest {
        val item = context.item
        return SourceRequest(
            mediaKey = "tmdb-${item.type}-${item.id}${context.seasonNumber?.let { "-s$it" }.orEmpty()}${context.episode?.let { "-e${it.number}" }.orEmpty()}",
            title = item.title,
            originalTitle = item.originalTitle,
            year = item.year,
            type = if (item.type == "tv") "show" else "movie",
            seasonNumber = context.seasonNumber,
            episodeNumber = context.episode?.number
        )
    }

    private fun networkMessage(error: Throwable): String = when {
        error.message?.contains("Failed to connect", ignoreCase = true) == true ->
            "Backend'e ulasilamadi. Ayarlar'dan bilgisayarin IP adresini kontrol et."
        else -> error.message ?: "Beklenmeyen baglanti hatasi."
    }
}


package com.salicinema.app.ui

import android.app.Application
import android.os.Build
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.viewModelScope
import com.google.gson.Gson
import com.salicinema.app.BuildConfig
import com.salicinema.app.data.BackendStore
import com.salicinema.app.data.CatalogItem
import com.salicinema.app.data.ContinueWatchingItem
import com.salicinema.app.data.EpisodeItem
import com.salicinema.app.data.HomeResponse
import com.salicinema.app.data.MediaDetail
import com.salicinema.app.data.MobileReleaseResponse
import com.salicinema.app.data.PlaybackAudioTrack
import com.salicinema.app.data.PlaybackMedia
import com.salicinema.app.data.PlaybackSubtitleTrack
import com.salicinema.app.data.PairingClaimRequest
import com.salicinema.app.data.ResolveRequest
import com.salicinema.app.data.SaliRepository
import com.salicinema.app.data.SeasonDetail
import com.salicinema.app.data.SegmentPlaybackResponse
import com.salicinema.app.data.SourceRequest
import com.salicinema.app.data.SourceResponse
import com.salicinema.app.data.sourceChoices
import com.salicinema.app.data.SharedStatePatch
import com.salicinema.app.data.SharedWatchedEntry
import com.salicinema.app.data.SubtitleCatalogRequest
import com.salicinema.app.data.SubtitleCacheRequest
import com.salicinema.app.data.WatchedEpisode
import com.salicinema.app.data.WatchlistEntry
import kotlinx.coroutines.delay
import kotlinx.coroutines.Job
import kotlinx.coroutines.isActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import retrofit2.HttpException

data class PairingUiState(
    val paired: Boolean = false,
    val deviceName: String = "",
    val loading: Boolean = false,
    val message: String = "",
    val error: String = ""
)

data class AndroidUpdateUiState(
    val checking: Boolean = false,
    val available: MobileReleaseResponse? = null,
    val current: Boolean = false,
    val error: String = ""
)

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

class MainViewModel(
    application: Application,
    private val savedStateHandle: SavedStateHandle
) : AndroidViewModel(application) {
    private val store = BackendStore(application)
    private val repository = SaliRepository()
    private val gson = Gson()
    private val syncFlushMutex = Mutex()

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

    val watchlistEntries = store.watchlistEntries.stateIn(
        viewModelScope,
        SharingStarted.Eagerly,
        emptyList()
    )

    private val _pairing = MutableStateFlow(PairingUiState())
    val pairing: StateFlow<PairingUiState> = _pairing.asStateFlow()

    private val _androidUpdate = MutableStateFlow(AndroidUpdateUiState())
    val androidUpdate: StateFlow<AndroidUpdateUiState> = _androidUpdate.asStateFlow()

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

    private val _sourceContext = MutableStateFlow(
        savedStateHandle.get<String>(SAVED_SOURCE_CONTEXT)?.let {
            runCatching { gson.fromJson(it, SourceContext::class.java) }.getOrNull()
        }
    )
    val sourceContext: StateFlow<SourceContext?> = _sourceContext.asStateFlow()

    private val _playback = MutableStateFlow(
        savedStateHandle.get<String>(SAVED_PLAYBACK)?.let {
            runCatching { gson.fromJson(it, PlaybackMedia::class.java) }.getOrNull()
        }
    )
    val playback: StateFlow<PlaybackMedia?> = _playback.asStateFlow()
    private var pendingResumePositionMs: Long? = null
    private var seekPrefetchJob: Job? = null
    private var sourceResolveJob: Job? = null
    private var sourceGeneration = 0L

    private var homeCache: HomeResponse? = null
    private val detailCache = linkedMapOf<Pair<String, Int>, MediaDetail>()
    private val seasonCache = linkedMapOf<Pair<Int, Int>, SeasonDetail>()
    private val searchCache = linkedMapOf<String, List<CatalogItem>>()
    private var activeDetailKey: Pair<String, Int>? = null
    private var activeSeasonKey: Pair<Int, Int>? = null
    private var loadingDetailKey: Pair<String, Int>? = null
    private var loadingSeasonKey: Pair<Int, Int>? = null
    private var searchRequestId: Long = 0L

    init {
        viewModelScope.launch {
            store.deviceToken.collect { token ->
                repository.setDeviceToken(token)
                val name = store.getDeviceName()
                _pairing.value = _pairing.value.copy(
                    paired = token.isNotBlank(),
                    deviceName = name
                )
            }
        }
        viewModelScope.launch {
            while (true) {
                syncFromServer(showFeedback = false)
                // Continue-watching writes are reported separately by the player.
                // Pulling the complete shared state every 15 seconds caused needless
                // DataStore/network contention during 4K playback.
                delay(60_000L)
            }
        }
        viewModelScope.launch {
            delay(8_000L)
            checkForAndroidUpdate(showFeedback = false)
        }
    }

    fun loadHome() {
        homeCache?.let {
            _home.value = LoadState.Ready(it)
            return
        }
        if (_home.value is LoadState.Loading) return
        viewModelScope.launch {
            _home.value = LoadState.Loading
            _home.value = runCatching {
                var activeBackendUrl = store.getBackendUrl()
                var profileResult = if (activeBackendUrl.contains("10.0.2.2")) {
                    Result.failure(IllegalStateException("Gercek cihazda PC adresi araniyor."))
                } else {
                    runCatching { repository.systemProfile(activeBackendUrl) }
                }
                if (profileResult.isFailure) {
                    repository.discoverLocalBackend()?.let { discoveredUrl ->
                        activeBackendUrl = discoveredUrl
                        store.setBackendUrl(discoveredUrl)
                        profileResult = runCatching { repository.systemProfile(discoveredUrl) }
                    }
                }
                val profile = profileResult.getOrThrow()
                check(profile.ok && profile.contractVersion >= SaliRepository.REQUIRED_BACKEND_CONTRACT) {
                    "Eski Sali Cinema sunucusu algilandi. Masaustu uygulamasini guncelle."
                }
                check(profile.mode == "desktop-unified") {
                    "Telefon ortak cache kullanmiyor. Masaustu uygulamasini acip 3210 portuna baglan."
                }
                repository.home(activeBackendUrl)
            }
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
        sourceResolveJob?.cancel()
        sourceGeneration += 1L
        setSourceContext(SourceContext(item, episode, seasonNumber))
        _source.value = LoadState.Idle
        findSource()
    }

    fun findSource() {
        val context = _sourceContext.value ?: return
        val generation = sourceGeneration
        val mediaKey = sourceRequest(context).mediaKey
        sourceResolveJob?.cancel()
        sourceResolveJob = viewModelScope.launch {
            _source.value = LoadState.Loading
            val request = sourceRequest(context)
            runCatching { repository.findSource(store.getBackendUrl(), request) }
                .onSuccess { response ->
                    if (!isActive || !isCurrentSourceRequest(generation, mediaKey)) return@onSuccess
                    _source.value = LoadState.Ready(response.copy(
                        error = response.error ?: if (response.sourceChoices().isEmpty()) "Hazır kaynak bulunamadı." else null
                    ))
                    startSourcePrefetch(response)
                }
                .onFailure { error ->
                    if (!isActive || !isCurrentSourceRequest(generation, mediaKey)) return@onFailure
                    _source.value = LoadState.Failed(networkMessage(error))
                }
        }
    }

    fun resolveManual(link: String, onResolved: ((SourceResponse) -> Unit)? = null) {
        val context = _sourceContext.value ?: return
        if (link.isBlank()) return
        val generation = sourceGeneration
        val mediaKey = sourceRequest(context).mediaKey
        sourceResolveJob?.cancel()
        sourceResolveJob = viewModelScope.launch {
            _source.value = LoadState.Loading
            val request = sourceRequest(context)
            runCatching {
                repository.resolveSource(
                    store.getBackendUrl(),
                    ResolveRequest(
                        link = link.trim(),
                        mediaKey = request.mediaKey,
                        title = request.title,
                        originalTitle = request.originalTitle,
                        year = request.year,
                        type = request.type,
                        seasonNumber = request.seasonNumber,
                        episodeNumber = request.episodeNumber,
                        tmdbId = request.tmdbId
                    )
                )
            }.onSuccess { response ->
                if (!isActive || !isCurrentSourceRequest(generation, mediaKey)) return@onSuccess
                _source.value = LoadState.Ready(
                    response.copy(error = response.error ?: if (response.streamUrl.isNullOrBlank()) "Kaynak çözümlenemedi." else null)
                )
                startSourcePrefetch(response)
                if (!response.streamUrl.isNullOrBlank() && response.error.isNullOrBlank()) onResolved?.invoke(response)
            }.onFailure { error ->
                if (!isActive || !isCurrentSourceRequest(generation, mediaKey)) return@onFailure
                _source.value = LoadState.Failed(networkMessage(error))
            }
        }
    }

    private fun startSourcePrefetch(response: SourceResponse) {
        val sessionId = response.nativeSessionId
            ?: response.streamUrl
                ?.let { Regex("/api/real-debrid/(?:stream|transcode-audio)/([^/?#]+)").find(it) }
                ?.groupValues
                ?.getOrNull(1)
            ?: return
        viewModelScope.launch {
            runCatching { repository.prefetch(
                baseUrl = store.getBackendUrl(),
                sessionId = sessionId,
                startSeconds = 0.0,
                targetSeconds = 8.0
            ) }
        }
    }

    fun preparePlaybackSeek(media: PlaybackMedia, targetMs: Long) {
        val sessionId = Regex("/api/real-debrid/(?:stream|transcode-audio)/([^/?#]+)")
            .find(media.streamUrl)
            ?.groupValues
            ?.getOrNull(1)
            ?: return
        seekPrefetchJob?.cancel()
        seekPrefetchJob = viewModelScope.launch {
            runCatching { repository.prefetch(
                baseUrl = store.getBackendUrl(),
                sessionId = sessionId,
                startSeconds = targetMs.coerceAtLeast(0L) / 1_000.0,
                targetSeconds = 6.0
            ) }
        }
    }

    fun play(response: SourceResponse) {
        val context = _sourceContext.value ?: return
        val streamPath = response.transcodeAudioUrl ?: response.streamUrl ?: return
        startSourcePrefetch(response)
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
                ?: response.nativeSessionId
            val playbackBase = PlaybackMedia(
                title = context.episode?.let { "${context.item.title} - S${context.seasonNumber.toString().padStart(2, '0')}E${it.number.toString().padStart(2, '0')} - ${it.name}" }
                    ?: context.item.title,
                subtitle = response.filename.orEmpty(),
                streamUrl = repository.absoluteUrl(savedBackendUrl, streamPath) ?: return@launch,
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
                audioTranscodeUrl = sessionId?.let {
                    repository.absoluteUrl(savedBackendUrl, "/api/real-debrid/transcode-audio/$it")
                },
                sessionId = sessionId.orEmpty(),
                resumePositionMs = resumePositionMs,
                authorizationToken = store.getDeviceToken()
            )

            // Start the video immediately. Subtitle discovery continues without holding the player screen.
            setPlayback(playbackBase)
            val audioTracks = sessionId
                ?.let { runCatching { repository.embeddedAudioTracks(savedBackendUrl, it) }.getOrDefault(emptyList()) }
                .orEmpty()
                .filter { it.streamIndex >= 0 }
                .map { track ->
                    PlaybackAudioTrack(
                        id = track.id.ifBlank { "embedded-audio-${track.streamIndex}" },
                        streamIndex = track.streamIndex,
                        label = track.label.ifBlank { "Ses ${track.streamIndex}" },
                        language = track.language,
                        codecName = track.codecName,
                        channels = track.channels,
                        isDefault = track.isDefault
                    )
                }
            if (_playback.value?.streamUrl == playbackBase.streamUrl && audioTracks.isNotEmpty()) {
                setPlayback(playbackBase.copy(audioTracks = audioTracks))
            }
            val ai = if (context.episode != null && context.seasonNumber != null) {
                runCatching {
                    repository.aiSubtitle(
                        savedBackendUrl,
                        context.item.originalTitle.ifBlank { context.item.title },
                        context.seasonNumber,
                        context.episode.number
                    )
                }.getOrNull()
            } else null
            val embeddedTracks = sessionId
                ?.let { runCatching { repository.embeddedSubtitles(savedBackendUrl, it) }.getOrDefault(emptyList()) }
                .orEmpty()
                .filter { it.supported }
                .map { track ->
                    PlaybackSubtitleTrack(
                        id = track.id.ifBlank { "embedded-${track.streamIndex}" },
                        label = track.label.ifBlank { "Altyazı ${track.streamIndex}" },
                        language = track.language.ifBlank { "und" },
                        url = repository.absoluteUrl(
                            savedBackendUrl,
                            "/api/real-debrid/subtitles/$sessionId/${track.streamIndex}.vtt"
                        ).orEmpty()
                    )
                }
            val catalogTracks = runCatching { repository.subtitleCatalog(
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
            ) }.getOrDefault(emptyList()).mapNotNull { track ->
                val absoluteUrl = repository.absoluteUrl(savedBackendUrl, track.url)
                    ?.takeIf { it.isNotBlank() }
                    ?: return@mapNotNull null
                val vttUrl = absoluteUrl + if (absoluteUrl.contains('?')) "&format=vtt" else "?format=vtt"
                PlaybackSubtitleTrack(
                    id = track.id.ifBlank { "catalog-${track.url.hashCode()}" },
                    label = track.label.ifBlank { if (track.language == "tr") "Türkçe" else "Altyazı" },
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
                            label = "AI Türkçe Altyazı",
                            language = "tr",
                            url = aiVttUrl
                        )
                    )
                }
                addAll(embeddedTracks.filter { it.url.isNotBlank() })
            }.distinctBy { it.url }
            if (_playback.value?.streamUrl == playbackBase.streamUrl) {
                setPlayback(playbackBase.copy(
                    aiVttUrl = aiVttUrl,
                    subtitleTracks = subtitleTracks,
                    audioTracks = audioTracks
                ))
            }
        }
    }

    suspend fun prepareSegmentPlayback(
        media: PlaybackMedia,
        targetMs: Long,
        audioStreamIndex: Int?,
        operationKind: String
    ): SegmentPlaybackResponse {
        if (media.sessionId.isBlank()) {
            return SegmentPlaybackResponse(error = "Medya oturumu bulunamadi.")
        }
        return repository.segmentPlayback(
            baseUrl = store.getBackendUrl(),
            sessionId = media.sessionId,
            startSeconds = targetMs.coerceAtLeast(0L) / 1_000.0,
            audioStreamIndex = audioStreamIndex,
            operationKind = operationKind
        )
    }

    suspend fun importSubtitle(
        media: PlaybackMedia,
        content: String,
        fileName: String
    ): PlaybackSubtitleTrack {
        val cleanName = fileName.substringBeforeLast('.').ifBlank { "Telefondan altyazi" }
        val normalizedName = fileName.lowercase()
        val language = if (
            Regex("(^|[._ -])(en|eng|english)([._ -]|$)").containsMatchIn(normalizedName)
        ) "en" else "tr"
        val extension = fileName.substringAfterLast('.', "srt").lowercase()
        val baseUrl = store.getBackendUrl()
        val saved = repository.saveSubtitle(
            baseUrl,
            SubtitleCacheRequest(
                mediaKey = media.mediaKey.ifBlank { "tmdb-${media.mediaType}-${media.tmdbId}" },
                type = media.mediaType,
                tmdbId = media.tmdbId,
                title = media.catalogTitle.ifBlank { media.title },
                originalTitle = media.originalTitle,
                year = media.year,
                seasonNumber = media.seasonNumber,
                episodeNumber = media.episodeNumber,
                sessionId = media.sessionId.ifBlank { null },
                content = content,
                label = cleanName,
                language = language,
                extension = ".$extension"
            )
        )
        val absoluteUrl = repository.absoluteUrl(baseUrl, saved.url)
            ?: throw IllegalStateException("Altyazi adresi olusturulamadi.")
        val vttUrl = absoluteUrl + if (absoluteUrl.contains('?')) "&format=vtt" else "?format=vtt"
        val imported = PlaybackSubtitleTrack(
            id = saved.id.ifBlank { "phone-${System.currentTimeMillis()}" },
            label = saved.label.ifBlank { cleanName },
            language = saved.language.ifBlank { language },
            url = vttUrl
        )
        if (_playback.value?.streamUrl == media.streamUrl) {
            val current = _playback.value ?: media
            setPlayback(current.copy(
                subtitleTracks = (listOf(imported) + current.subtitleTracks)
                    .distinctBy { it.url }
            ))
        }
        return imported
    }

    fun stopSegmentPlayback(playbackId: String) {
        if (playbackId.isBlank()) return
        viewModelScope.launch {
            runCatching { repository.stopSegmentPlayback(store.getBackendUrl(), playbackId) }
        }
    }

    fun savePlaybackProgress(media: PlaybackMedia, positionMs: Long, reportedDurationMs: Long) {
        if (media.mediaKey.isBlank() || positionMs < 15_000L) return
        val durationMs = maxOf(reportedDurationMs, media.durationMs)
        viewModelScope.launch {
            val finished = durationMs > 0L && (
                positionMs >= durationMs * 95L / 100L || durationMs - positionMs <= 60_000L
            )
            val now = System.currentTimeMillis()
            val progressItem = ContinueWatchingItem(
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
                removed = finished,
                updatedAt = now
            )
            if (finished) {
                store.removeContinueWatching(media.mediaKey)
                val seasonNumber = media.seasonNumber
                val episodeNumber = media.episodeNumber
                var watchedEntry: SharedWatchedEntry? = null
                if (seasonNumber != null && episodeNumber != null) {
                    val watched = WatchedEpisode(
                        mediaKey = media.mediaKey,
                        tmdbId = media.tmdbId,
                        seasonNumber = seasonNumber,
                        episodeNumber = episodeNumber,
                        watchedAt = now
                    )
                    store.markEpisodeWatched(watched)
                    watchedEntry = SharedWatchedEntry(
                        mediaKey = "show-${media.tmdbId}-S${seasonNumber.toString().padStart(2, '0')}E${episodeNumber.toString().padStart(2, '0')}",
                        watched = true,
                        tmdbId = media.tmdbId,
                        seasonNumber = seasonNumber,
                        episodeNumber = episodeNumber,
                        updatedAt = now
                    )
                }
                val patch = SharedStatePatch(
                    watchedEntries = listOfNotNull(watchedEntry),
                    continueWatching = listOf(progressItem)
                )
                store.enqueueSyncPatch(patch)
                flushSyncOutbox(store.getDeviceToken())
                return@launch
            }

            store.upsertContinueWatching(progressItem)
            store.enqueueSyncPatch(SharedStatePatch(continueWatching = listOf(progressItem)))
            flushSyncOutbox(store.getDeviceToken())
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
        sourceResolveJob?.cancel()
        sourceGeneration += 1L
        val generation = sourceGeneration
        val mediaKey = sourceRequest(context).mediaKey
        setSourceContext(context)
        _source.value = LoadState.Loading
        pendingResumePositionMs = saved.progressMs

        sourceResolveJob = viewModelScope.launch {
            runCatching { repository.findSource(store.getBackendUrl(), sourceRequest(context)) }
                .onSuccess { response ->
                    if (!isActive || !isCurrentSourceRequest(generation, mediaKey)) return@onSuccess
                    _source.value = LoadState.Ready(
                        response.copy(error = response.error ?: if (response.sourceChoices().isEmpty()) "Hazır kaynak bulunamadı." else null)
                    )
                    if (!response.streamUrl.isNullOrBlank()) {
                        play(response)
                        onPlayer()
                    } else {
                        pendingResumePositionMs = null
                        onSourceFallback()
                    }
                }
                .onFailure { error ->
                    if (!isActive || !isCurrentSourceRequest(generation, mediaKey)) return@onFailure
                    pendingResumePositionMs = null
                    _source.value = LoadState.Failed(networkMessage(error))
                    onSourceFallback()
                }
        }
    }

    fun removeContinueWatching(mediaKey: String) {
        viewModelScope.launch {
            val current = store.getContinueWatching(mediaKey)
            store.removeContinueWatching(mediaKey)
            if (current != null) {
                store.enqueueSyncPatch(
                    SharedStatePatch(
                        continueWatching = listOf(
                            current.copy(removed = true, updatedAt = System.currentTimeMillis())
                        )
                    )
                )
                flushSyncOutbox(store.getDeviceToken())
            }
        }
    }

    fun pairDevice(code: String) {
        val cleanCode = code.filter(Char::isDigit).take(6)
        if (cleanCode.length != 6) {
            _pairing.value = _pairing.value.copy(error = "PC ekranındaki 6 haneli kodu gir.", message = "")
            return
        }
        viewModelScope.launch {
            _pairing.value = _pairing.value.copy(loading = true, error = "", message = "")
            val deviceName = listOf(Build.MANUFACTURER, Build.MODEL)
                .filter(String::isNotBlank)
                .joinToString(" ")
                .ifBlank { "Android telefon" }
            val result = runCatching {
                repository.claimPairing(
                    store.getBackendUrl(),
                    PairingClaimRequest(
                        code = cleanCode,
                        deviceId = store.getOrCreateDeviceId(),
                        deviceName = deviceName
                    )
                )
            }
            result.onSuccess { response ->
                if (!response.ok || response.token.isBlank()) {
                    _pairing.value = _pairing.value.copy(
                        loading = false,
                        error = response.error ?: "Eşleştirme tamamlanamadı."
                    )
                    return@onSuccess
                }
                store.savePairing(response.token, response.device?.name ?: deviceName)
                pushLocalSnapshot(response.token)
                syncFromServer(showFeedback = false)
                _pairing.value = PairingUiState(
                    paired = true,
                    deviceName = response.device?.name ?: deviceName,
                    message = "Telefon PC ile güvenli biçimde eşleştirildi."
                )
            }.onFailure { error ->
                _pairing.value = _pairing.value.copy(
                    loading = false,
                    error = networkMessage(error),
                    message = ""
                )
            }
        }
    }

    fun disconnectDevice() {
        viewModelScope.launch {
            val token = store.getDeviceToken()
            val deviceId = store.getOrCreateDeviceId()
            if (token.isNotBlank()) {
                // Current backends may restrict this route to loopback; keep the
                // local credential only until the revoke attempt has completed.
                runCatching { repository.revokePairing(store.getBackendUrl(), deviceId) }
            }
            store.clearPairing()
            _pairing.value = PairingUiState(message = "Bu telefondaki bağlantı kaldırıldı.")
        }
    }

    fun refreshSharedState() {
        viewModelScope.launch { syncFromServer(showFeedback = true) }
    }

    fun checkForAndroidUpdate(showFeedback: Boolean = true) {
        viewModelScope.launch {
            if (showFeedback) _androidUpdate.value = _androidUpdate.value.copy(checking = true, error = "")
            runCatching { repository.mobileRelease(store.getBackendUrl()) }
                .onSuccess { release ->
                    val validPackage = release.androidPackage == BuildConfig.APPLICATION_ID
                    val productionRejectsDebug = !BuildConfig.DEBUG && release.debugSigned
                    _androidUpdate.value = when {
                        !release.ok -> AndroidUpdateUiState(error = release.error ?: "Güncelleme bilgisi alınamadı.")
                        !validPackage -> AndroidUpdateUiState(error = "Güncelleme paket adı bu uygulamayla uyuşmuyor.")
                        productionRejectsDebug -> AndroidUpdateUiState(error = "Sunucudaki APK üretim imzasına sahip değil.")
                        release.androidVersionCode > BuildConfig.VERSION_CODE -> AndroidUpdateUiState(available = release)
                        else -> AndroidUpdateUiState(current = true)
                    }
                }
                .onFailure { error ->
                    if (showFeedback) _androidUpdate.value = AndroidUpdateUiState(error = networkMessage(error))
                }
        }
    }

    fun isWatchlisted(item: MediaDetail): Boolean = watchlistEntries.value.any {
        it.mediaId == canonicalCatalogId(item.type, item.id) && it.added
    }

    fun toggleWatchlist(item: MediaDetail) {
        toggleWatchlistId(item.type, item.id)
    }

    fun toggleCatalogWatchlist(item: CatalogItem) {
        toggleWatchlistId(item.type, item.id)
    }

    private fun toggleWatchlistId(type: String, id: Int) {
        viewModelScope.launch {
            val mediaId = canonicalCatalogId(type, id)
            val added = watchlistEntries.value.none { it.mediaId == mediaId && it.added }
            val entry = WatchlistEntry(mediaId, added, System.currentTimeMillis())
            store.upsertWatchlist(entry)
            store.enqueueSyncPatch(SharedStatePatch(watchlistEntries = listOf(entry)))
            flushSyncOutbox(store.getDeviceToken())
        }
    }

    private suspend fun pushLocalSnapshot(token: String) {
        if (token.isBlank()) return
        val patch = SharedStatePatch(
            watchlistEntries = watchlistEntries.value,
            watchedEntries = watchedEpisodes.value.map {
                SharedWatchedEntry(
                    mediaKey = it.mediaKey,
                    watched = true,
                    tmdbId = it.tmdbId,
                    seasonNumber = it.seasonNumber,
                    episodeNumber = it.episodeNumber,
                    updatedAt = it.watchedAt.coerceAtLeast(1L)
                )
            },
            continueWatching = continueWatching.value
        )
        store.enqueueSyncPatch(patch)
        flushSyncOutbox(token)
    }

    private suspend fun syncFromServer(showFeedback: Boolean) {
        val token = store.getDeviceToken()
        if (token.isBlank()) return
        if (showFeedback) _pairing.value = _pairing.value.copy(loading = true, error = "", message = "")
        flushSyncOutbox(token)
        runCatching { repository.syncState(store.getBackendUrl(), token) }
            .onSuccess { state ->
                if (state.ok) {
                    store.replaceSyncedState(state)
                    if (showFeedback) {
                        _pairing.value = _pairing.value.copy(
                            paired = true,
                            loading = false,
                            message = "PC ile izleme hafızası güncel.",
                            error = ""
                        )
                    }
                }
            }
            .onFailure { error ->
                if (error is HttpException && error.code() == 401) {
                    store.clearPairing()
                    _pairing.value = PairingUiState(error = "PC bağlantısı kaldırılmış. Yeni eşleştirme kodunu gir.")
                    return@onFailure
                }
                if (showFeedback) {
                    _pairing.value = _pairing.value.copy(
                        loading = false,
                        error = networkMessage(error),
                        message = ""
                    )
                }
            }
    }

    private fun canonicalCatalogId(type: String, id: Int): String =
        "tmdb-${if (type == "tv" || type == "show") "tv" else "movie"}-$id"

    fun clearRecentSearches() {
        viewModelScope.launch { store.clearRecentSearches() }
    }

    fun clearPlayback() {
        setPlayback(null)
    }

    fun saveBackendUrl(value: String, onSaved: () -> Unit = {}) {
        viewModelScope.launch {
            sourceResolveJob?.cancel()
            sourceGeneration += 1L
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
            episodeNumber = context.episode?.number,
            tmdbId = item.id
        )
    }

    private fun isCurrentSourceRequest(generation: Long, mediaKey: String): Boolean =
        generation == sourceGeneration &&
            _sourceContext.value?.let(::sourceRequest)?.mediaKey == mediaKey

    private fun setSourceContext(context: SourceContext?) {
        _sourceContext.value = context
        savedStateHandle[SAVED_SOURCE_CONTEXT] = context?.let(gson::toJson)
    }

    private fun setPlayback(media: PlaybackMedia?) {
        _playback.value = media
        savedStateHandle[SAVED_PLAYBACK] = media?.let(gson::toJson)
    }

    private suspend fun flushSyncOutbox(token: String) {
        if (token.isBlank()) return
        syncFlushMutex.withLock {
            repeat(50) {
                val operation = store.nextSyncOperationForAttempt() ?: return@withLock
                val state = runCatching {
                    repository.mergeSync(store.getBackendUrl(), token, operation)
                }.getOrNull() ?: return@withLock
                if (!state.ok) return@withLock
                val acknowledgedId = state.sync?.operationId.orEmpty()
                if (acknowledgedId.isNotBlank() && acknowledgedId != operation.operationId) return@withLock
                store.acknowledgeSyncOperation(operation.operationId, state.revision)
                store.replaceSyncedState(state)
            }
        }
    }

    private fun networkMessage(error: Throwable): String = when {
        error.message?.contains("Failed to connect", ignoreCase = true) == true ->
            "Backend'e ulasilamadi. Ayarlar'dan bilgisayarin IP adresini kontrol et."
        else -> error.message ?: "Beklenmeyen baglanti hatasi."
    }

    private companion object {
        const val SAVED_SOURCE_CONTEXT = "source_context_json"
        const val SAVED_PLAYBACK = "playback_json"
    }
}


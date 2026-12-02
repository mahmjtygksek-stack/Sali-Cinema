package com.salicinema.app.data

data class CatalogItem(
    val id: Int = 0,
    val type: String = "movie",
    val title: String = "",
    val originalTitle: String = "",
    val year: Int? = null,
    val overview: String = "",
    val rating: Double = 0.0,
    val popularity: Double = 0.0,
    val posterUrl: String = "",
    val backdropUrl: String = "",
    val heroBackdropUrl: String = "",
    val genreIds: List<Int> = emptyList()
)

data class CatalogRow(
    val id: String = "",
    val title: String = "",
    val layout: String = "backdrop",
    val items: List<CatalogItem> = emptyList()
)

data class HomeResponse(
    val ok: Boolean = false,
    val hero: CatalogItem? = null,
    val rows: List<CatalogRow> = emptyList(),
    val error: String? = null
)

data class SystemProfile(
    val ok: Boolean = false,
    val service: String = "",
    val version: String = "",
    val contractVersion: Int = 0,
    val mode: String = "",
    val port: Int = 0
)

data class PairingClaimRequest(
    val code: String,
    val deviceId: String,
    val deviceName: String
)

data class PairedDevice(
    val id: String = "",
    val name: String = "",
    val pairedAt: Long = 0L,
    val lastSeenAt: Long = 0L
)

data class PairingClaimResponse(
    val ok: Boolean = false,
    val token: String = "",
    val device: PairedDevice? = null,
    val state: SharedStateResponse? = null,
    val error: String? = null
)

data class WatchlistEntry(
    val mediaId: String,
    val added: Boolean = true,
    val updatedAt: Long = 0L
)

data class SharedWatchedEntry(
    val mediaKey: String,
    val watched: Boolean = true,
    val tmdbId: Int = 0,
    val seasonNumber: Int? = null,
    val episodeNumber: Int? = null,
    val updatedAt: Long = 0L
)

data class SharedResumePoint(
    val tmdbId: Int,
    val season: Int,
    val episode: Int,
    val updatedAt: Long = 0L
)

data class SharedStateResponse(
    val ok: Boolean = false,
    val version: Int = 0,
    val protocolVersion: Int = 0,
    val revision: Long = 0L,
    val updatedAt: Long = 0L,
    val watchlistEntries: List<WatchlistEntry> = emptyList(),
    val watchedEntries: List<SharedWatchedEntry> = emptyList(),
    val resumePoints: List<SharedResumePoint> = emptyList(),
    val continueWatching: List<ContinueWatchingItem> = emptyList(),
    val sync: SharedSyncAcknowledgement? = null,
    val error: String? = null
)

data class SharedStatePatch(
    val watchlistEntries: List<WatchlistEntry> = emptyList(),
    val watchedEntries: List<SharedWatchedEntry> = emptyList(),
    val resumePoints: List<SharedResumePoint> = emptyList(),
    val continueWatching: List<ContinueWatchingItem> = emptyList()
)

data class SharedSyncAcknowledgement(
    val operationId: String = "",
    val acknowledged: Boolean = false,
    val duplicate: Boolean = false,
    val appliedRevision: Long = 0L,
    val rebased: Boolean = false
)

data class SharedSyncOperation(
    val operationId: String,
    val clientId: String,
    val baseRevision: Long,
    val createdAt: Long,
    val attempts: Int = 0,
    val patch: SharedStatePatch
)

data class SyncMergeRequest(
    val protocolVersion: Int = 2,
    val clientId: String,
    val operationId: String,
    val baseRevision: Long,
    val patch: SharedStatePatch
)

data class MobileReleaseResponse(
    val ok: Boolean = false,
    val androidPackage: String = "",
    val androidVersion: String = "",
    val androidVersionCode: Int = 0,
    val artifact: String = "",
    val bytes: Long = 0L,
    val sha256: String = "",
    val signerSha256: String = "",
    val debugSigned: Boolean = false,
    val downloadUrl: String = "",
    val error: String? = null
)

data class DetailResponse(
    val ok: Boolean = false,
    val item: MediaDetail? = null,
    val error: String? = null
)

data class MediaDetail(
    val id: Int = 0,
    val type: String = "movie",
    val title: String = "",
    val originalTitle: String = "",
    val year: Int? = null,
    val overview: String = "",
    val rating: Double = 0.0,
    val posterUrl: String = "",
    val backdropUrl: String = "",
    val heroBackdropUrl: String = "",
    val genres: List<String> = emptyList(),
    val runtimeMinutes: Int = 0,
    val certification: String = "",
    val studios: List<StudioItem> = emptyList(),
    val seasons: List<SeasonItem> = emptyList(),
    val cast: List<CastItem> = emptyList(),
    val trailerUrl: String = "",
    val imdbId: String = "",
    val similar: List<CatalogItem> = emptyList()
)

data class StudioItem(val id: Int = 0, val name: String = "", val logoUrl: String = "")
data class CastItem(val id: Int = 0, val name: String = "", val character: String = "", val imageUrl: String = "")

data class SeasonItem(
    val number: Int = 0,
    val name: String = "",
    val episodeCount: Int = 0,
    val overview: String = "",
    val posterUrl: String = "",
    val airDate: String = ""
)

data class SeasonResponse(
    val ok: Boolean = false,
    val season: SeasonDetail? = null,
    val error: String? = null
)

data class SeasonDetail(
    val number: Int = 0,
    val name: String = "",
    val overview: String = "",
    val posterUrl: String = "",
    val episodes: List<EpisodeItem> = emptyList()
)

data class EpisodeItem(
    val id: Int = 0,
    val number: Int = 0,
    val name: String = "",
    val overview: String = "",
    val airDate: String = "",
    val runtimeMinutes: Int = 0,
    val rating: Double = 0.0,
    val stillUrl: String = ""
)

data class SearchResponse(
    val ok: Boolean = false,
    val items: List<CatalogItem> = emptyList(),
    val error: String? = null
)

data class SourceRequest(
    val mediaKey: String,
    val title: String,
    val originalTitle: String = "",
    val year: Int? = null,
    val type: String,
    val seasonNumber: Int? = null,
    val episodeNumber: Int? = null,
    val avoidDolbyVision: Boolean = true,
    val preferredMaxQuality: Int = 2160,
    val tmdbId: Int? = null,
    val includeAddons: Boolean = true
)

data class ResolveRequest(
    val link: String,
    val mediaKey: String,
    val title: String,
    val originalTitle: String = "",
    val year: Int? = null,
    val type: String,
    val seasonNumber: Int? = null,
    val episodeNumber: Int? = null,
    val remember: Boolean = true,
    val tmdbId: Int? = null
)

data class SourceResponse(
    val streamUrl: String? = null,
    val transcodeAudioUrl: String? = null,
    val nativeSessionId: String? = null,
    val filename: String? = null,
    val filesize: Long? = null,
    val host: String? = null,
    val sourceProfile: SourceProfile? = null,
    val error: String? = null,
    val suggestions: List<SourceSuggestion> = emptyList(),
    val savedSources: List<SourceSuggestion> = emptyList()
)

data class PrefetchRequest(
    val startSeconds: Double = 0.0,
    val targetSeconds: Double = 8.0
)

data class PrefetchResponse(
    val ok: Boolean = false,
    val local: Boolean = false,
    val targetSeconds: Double = 0.0,
    val targetBytes: Long = 0L
)

data class SegmentPlaybackRequest(
    val start: Double = 0.0,
    val audioStreamIndex: Int? = null,
    val operationKind: String = "startup"
)

data class SegmentAudioVariant(
    val hlsIndex: Int = 0,
    val streamIndex: Int = -1,
    val language: String = "",
    val label: String = ""
)

data class SegmentPlaybackResponse(
    val ok: Boolean = false,
    val playbackId: String = "",
    val playlistUrl: String = "",
    val audioVariants: List<SegmentAudioVariant> = emptyList(),
    val readySegments: Int = 0,
    val readySeconds: Double = 0.0,
    val requestedTarget: Double = 0.0,
    val snappedFrom: Double? = null,
    val timelineOffset: Double = 0.0,
    val localTarget: Double = 0.0,
    val resolvedAbsoluteTarget: Double = 0.0,
    val prepareMs: Long = 0L,
    val error: String? = null,
    val detail: String? = null
)

data class SourceSuggestion(
    val streamUrl: String? = null,
    val sourceLink: String? = null,
    val filename: String? = null,
    val filesize: Long? = null,
    val host: String? = null,
    val sourceProfile: SourceProfile? = null,
    val transcodeAudioUrl: String? = null,
    val nativeSessionId: String? = null
)

fun SourceSuggestion.toSourceResponse(): SourceResponse = SourceResponse(
    streamUrl = streamUrl,
    transcodeAudioUrl = transcodeAudioUrl,
    nativeSessionId = nativeSessionId,
    filename = filename,
    filesize = filesize,
    host = host,
    sourceProfile = sourceProfile
)

fun SourceResponse.sourceChoices(): List<SourceSuggestion> {
    val candidates = buildList {
        if (!streamUrl.isNullOrBlank()) add(SourceSuggestion(
            streamUrl = streamUrl,
            transcodeAudioUrl = transcodeAudioUrl,
            nativeSessionId = nativeSessionId,
            filename = filename,
            filesize = filesize,
            host = host,
            sourceProfile = sourceProfile
        ))
        addAll(savedSources)
        addAll(suggestions)
    }
    val streams = mutableSetOf<String>()
    val links = mutableSetOf<String>()
    return candidates.filter { candidate ->
        val stream = candidate.streamUrl?.takeIf(String::isNotBlank)
        val link = candidate.sourceLink?.takeIf(String::isNotBlank)
        val duplicate = stream != null && stream in streams || link != null && link in links
        if (stream != null) streams.add(stream)
        if (link != null) links.add(link)
        (stream != null || link != null) && !duplicate
    }
}

data class SourceProfile(val label: String? = null, val qualityTier: Int? = null, val isHeavy: Boolean? = null)

data class AiAvailability(
    val ok: Boolean = false,
    val available: Boolean = false,
    val vtt_url: String? = null,
    val srt_url: String? = null
)

data class EmbeddedSubtitleResponse(
    val tracks: List<EmbeddedSubtitleTrack> = emptyList()
)

data class EmbeddedSubtitleTrack(
    val id: String = "",
    val streamIndex: Int = 0,
    val label: String = "",
    val language: String = "",
    val title: String = "",
    val codecName: String = "",
    val supported: Boolean = false
)

data class EmbeddedAudioResponse(
    val tracks: List<EmbeddedAudioTrack> = emptyList()
)

data class EmbeddedAudioTrack(
    val id: String = "",
    val streamIndex: Int = -1,
    val label: String = "",
    val language: String = "",
    val title: String = "",
    val codecName: String = "",
    val channels: Int = 0,
    val channelLayout: String = "",
    val bitRate: Long = 0L,
    val sampleRate: Int = 0,
    val isDefault: Boolean = false,
    val isCommentary: Boolean = false
)

data class SubtitleCatalogRequest(
    val mediaKey: String,
    val type: String,
    val tmdbId: Int,
    val title: String,
    val originalTitle: String,
    val year: Int?,
    val seasonNumber: Int?,
    val episodeNumber: Int?,
    val filename: String,
    val filesize: Long,
    val sessionId: String?
)

data class SubtitleCatalogResponse(
    val cachedTracks: List<CatalogSubtitleTrack> = emptyList()
)

data class SubtitleCacheRequest(
    val mediaKey: String,
    val type: String,
    val tmdbId: Int,
    val title: String,
    val originalTitle: String,
    val year: Int?,
    val seasonNumber: Int?,
    val episodeNumber: Int?,
    val filename: String = "",
    val filesize: Long = 0L,
    val sessionId: String?,
    val content: String,
    val label: String,
    val language: String,
    val extension: String
)

data class SubtitleCacheResponse(
    val cacheKey: String = "",
    val track: CatalogSubtitleTrack = CatalogSubtitleTrack()
)

data class CatalogSubtitleTrack(
    val id: String = "",
    val label: String = "",
    val language: String = "",
    val source: String = "",
    val url: String = ""
)

data class PlaybackSubtitleTrack(
    val id: String,
    val label: String,
    val language: String,
    val url: String
)

data class PlaybackAudioTrack(
    val id: String,
    val streamIndex: Int,
    val label: String,
    val language: String = "",
    val codecName: String = "",
    val channels: Int = 0,
    val isDefault: Boolean = false
)

data class ContinueWatchingItem(
    val mediaKey: String,
    val tmdbId: Int,
    val type: String,
    val title: String,
    val originalTitle: String = "",
    val year: Int? = null,
    val posterUrl: String = "",
    val backdropUrl: String = "",
    val seasonNumber: Int? = null,
    val episodeNumber: Int? = null,
    val episodeName: String = "",
    val runtimeMinutes: Int = 0,
    val progressMs: Long = 0L,
    val durationMs: Long = 0L,
    val removed: Boolean = false,
    val updatedAt: Long = 0L
)


data class WatchedEpisode(
    val mediaKey: String,
    val tmdbId: Int,
    val seasonNumber: Int,
    val episodeNumber: Int,
    val watchedAt: Long = 0L
)
data class PlaybackMedia(
    val title: String,
    val subtitle: String,
    val streamUrl: String,
    val aiVttUrl: String? = null,
    val subtitleTracks: List<PlaybackSubtitleTrack> = emptyList(),
    val audioTracks: List<PlaybackAudioTrack> = emptyList(),
    val audioTranscodeUrl: String? = null,
    val sessionId: String = "",
    val year: Int? = null,
    val durationMs: Long = 0L,
    val isTranscodedAudio: Boolean = false,
    val mediaKey: String = "",
    val catalogTitle: String = "",
    val tmdbId: Int = 0,
    val mediaType: String = "movie",
    val originalTitle: String = "",
    val posterUrl: String = "",
    val backdropUrl: String = "",
    val seasonNumber: Int? = null,
    val episodeNumber: Int? = null,
    val episodeName: String = "",
    val resumePositionMs: Long = 0L,
    /** Pairing credential used only as an HTTP request header, never a URL query. */
    val authorizationToken: String = ""
)



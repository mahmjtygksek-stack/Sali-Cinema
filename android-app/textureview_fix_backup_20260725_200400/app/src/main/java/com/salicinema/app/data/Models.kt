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
    val preferredMaxQuality: Int = 2160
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
    val remember: Boolean = true
)

data class SourceResponse(
    val streamUrl: String? = null,
    val transcodeAudioUrl: String? = null,
    val filename: String? = null,
    val filesize: Long? = null,
    val host: String? = null,
    val error: String? = null,
    val suggestions: List<SourceSuggestion> = emptyList()
)

data class SourceSuggestion(
    val streamUrl: String? = null,
    val sourceLink: String? = null,
    val filename: String? = null,
    val filesize: Long? = null,
    val host: String? = null,
    val sourceProfile: SourceProfile? = null
)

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
    val resumePositionMs: Long = 0L
)



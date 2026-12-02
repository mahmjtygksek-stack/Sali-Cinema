package com.salicinema.app.data

import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST
import retrofit2.http.DELETE
import retrofit2.http.Path
import retrofit2.http.Query

interface SaliApi {
    @GET("api/personal-media")
    suspend fun deviceFilms(): com.salicinema.app.ui.DeviceFilmList
    @POST("api/personal-media/{id}/play")
    suspend fun playDeviceFilm(@Path("id") id: String): com.salicinema.app.ui.DeviceFilmSource
    @POST("api/personal-media/{id}/progress")
    suspend fun deviceFilmProgress(@Path("id") id: String, @Body progress: com.salicinema.app.ui.DeviceFilmProgress): okhttp3.ResponseBody

    @GET("api/system/profile")
    suspend fun systemProfile(): SystemProfile

    @POST("api/pairing/claim")
    suspend fun claimPairing(@Body request: PairingClaimRequest): PairingClaimResponse

    @DELETE("api/pairing/devices/{deviceId}")
    suspend fun revokePairing(@Path("deviceId") deviceId: String)

    @GET("api/sync/state")
    suspend fun syncState(@Header("Authorization") authorization: String): SharedStateResponse

    @GET("api/mobile/release")
    suspend fun mobileRelease(): MobileReleaseResponse

    @POST("api/sync/merge")
    suspend fun mergeSync(
        @Header("Authorization") authorization: String,
        @Body request: SyncMergeRequest
    ): SharedStateResponse

    @GET("api/mobile/home")
    suspend fun home(): HomeResponse

    @GET("api/mobile/detail")
    suspend fun detail(@Query("type") type: String, @Query("id") id: Int): DetailResponse

    @GET("api/mobile/tv/{id}/season/{season}")
    suspend fun season(@Path("id") id: Int, @Path("season") season: Int): SeasonResponse

    @GET("api/mobile/search")
    suspend fun search(@Query("q") query: String): SearchResponse

    @POST("api/real-debrid/search")
    suspend fun findSource(@Body request: SourceRequest): SourceResponse

    @POST("api/real-debrid/resolve")
    suspend fun resolveSource(@Body request: ResolveRequest): SourceResponse

    @POST("api/real-debrid/prefetch/{sessionId}")
    suspend fun prefetch(
        @Path("sessionId") sessionId: String,
        @Body request: PrefetchRequest
    ): PrefetchResponse

    @POST("api/real-debrid/segment-playback/{sessionId}")
    suspend fun segmentPlayback(
        @Path("sessionId") sessionId: String,
        @Body request: SegmentPlaybackRequest
    ): SegmentPlaybackResponse

    @DELETE("api/real-debrid/segment-playback/{playbackId}")
    suspend fun stopSegmentPlayback(@Path("playbackId") playbackId: String)

    @GET("api/ai-subtitles/availability")
    suspend fun aiSubtitle(
        @Query("title") title: String,
        @Query("season") season: Int,
        @Query("episode") episode: Int,
        @Query("language") language: String = "tr"
    ): AiAvailability

    @GET("api/real-debrid/subtitles/{sessionId}")
    suspend fun embeddedSubtitles(@Path("sessionId") sessionId: String): EmbeddedSubtitleResponse

    @GET("api/real-debrid/audio-tracks/{sessionId}")
    suspend fun embeddedAudioTracks(@Path("sessionId") sessionId: String): EmbeddedAudioResponse

    @POST("api/subtitles/catalog")
    suspend fun subtitleCatalog(@Body request: SubtitleCatalogRequest): SubtitleCatalogResponse

    @POST("api/subtitles/cache")
    suspend fun saveSubtitle(@Body request: SubtitleCacheRequest): SubtitleCacheResponse
}

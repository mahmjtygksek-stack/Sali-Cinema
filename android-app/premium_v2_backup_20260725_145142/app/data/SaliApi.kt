package com.salicinema.app.data

import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

interface SaliApi {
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

    @GET("api/ai-subtitles/availability")
    suspend fun aiSubtitle(
        @Query("title") title: String,
        @Query("season") season: Int,
        @Query("episode") episode: Int,
        @Query("language") language: String = "tr"
    ): AiAvailability

    @GET("api/real-debrid/subtitles/{sessionId}")
    suspend fun embeddedSubtitles(@Path("sessionId") sessionId: String): EmbeddedSubtitleResponse

    @POST("api/subtitles/catalog")
    suspend fun subtitleCatalog(@Body request: SubtitleCatalogRequest): SubtitleCatalogResponse
}

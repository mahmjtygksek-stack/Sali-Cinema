package com.salicinema.app.data

import com.google.gson.Gson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SourceChoicesTest {
    private val gson = Gson()

    @Test
    fun queryIncludesTmdbAndAddonsWithoutChangingLegacyAutoplayOptions() {
        val request = SourceRequest(
            mediaKey = "tmdb-tv-202-s2-e3", title = "Fixture", type = "show",
            seasonNumber = 2, episodeNumber = 3, tmdbId = 202
        )
        val json = gson.toJsonTree(request).asJsonObject
        assertEquals(202, json["tmdbId"].asInt)
        assertTrue(json["includeAddons"].asBoolean)
        assertEquals(2, json["seasonNumber"].asInt)
        assertEquals(3, json["episodeNumber"].asInt)
        assertFalse(json.has("listSavedSources"))
        assertTrue(SourceRequest(mediaKey = "legacy", title = "Legacy", type = "movie").includeAddons)
    }

    @Test
    fun opaqueChoicesRemainDistinctWithoutReadyStreams() {
        val addon = SourceSuggestion(sourceLink = "addon:" + "a".repeat(32), filename = "Addon fixture")
        val alternative = SourceSuggestion(sourceLink = "addon:" + "b".repeat(32), filename = "Alternative")
        val personal = SourceSuggestion(sourceLink = "personal:fixture")
        val magnet = SourceSuggestion(sourceLink = "magnet:?xt=urn:btih:fixture")
        val choices = SourceResponse(suggestions = listOf(addon, alternative, personal, magnet)).sourceChoices()
        assertEquals(listOf(addon, alternative, personal, magnet), choices)
        assertTrue(choices.all { it.streamUrl == null })
    }

    @Test
    fun pickerEnvelopeParsesAndDeduplicatesSavedAndSuggestedRows() {
        val link = "addon:" + "a".repeat(32)
        val response = gson.fromJson(
            """{"savedSource":true,"savedSources":[{"sourceLink":"$link","filename":"Fixture"}],"suggestions":[{"sourceLink":"$link","filename":"Fixture"},{"sourceLink":"personal:fixture"}]}""",
            SourceResponse::class.java
        )
        assertEquals(listOf(link, "personal:fixture"), response.sourceChoices().map { it.sourceLink })
    }

    @Test
    fun readySourcesKeepAudioAndNativeSessionWhenMixedWithLinks() {
        val response = SourceResponse(
            streamUrl = "/api/real-debrid/stream/ready",
            transcodeAudioUrl = "/api/real-debrid/transcode-audio/ready",
            nativeSessionId = "ready",
            suggestions = listOf(
                SourceSuggestion(streamUrl = "/api/real-debrid/stream/ready"),
                SourceSuggestion(sourceLink = "addon:" + "a".repeat(32)),
                SourceSuggestion(
                    streamUrl = "/api/real-debrid/stream/alternative",
                    transcodeAudioUrl = "/api/real-debrid/transcode-audio/alternative",
                    nativeSessionId = "alternative"
                )
            )
        )
        val choices = response.sourceChoices()
        assertEquals(3, choices.size)
        assertEquals(response.transcodeAudioUrl, choices.first().toSourceResponse().transcodeAudioUrl)
        assertEquals("ready", choices.first().toSourceResponse().nativeSessionId)
        assertEquals("alternative", choices.last().toSourceResponse().nativeSessionId)
        assertEquals("/api/real-debrid/transcode-audio/alternative", choices.last().toSourceResponse().transcodeAudioUrl)
    }

    @Test
    fun emptyRowsAreExcludedAndLegacyResponseRemainsPlayable() {
        assertTrue(SourceResponse(suggestions = listOf(SourceSuggestion(), SourceSuggestion(streamUrl = " ", sourceLink = ""))).sourceChoices().isEmpty())
        val legacy = gson.fromJson("""{"streamUrl":"https://video.test/legacy","filename":"Legacy"}""", SourceResponse::class.java)
        assertEquals("https://video.test/legacy", legacy.sourceChoices().single().toSourceResponse().streamUrl)
    }

    @Test
    fun resolveDtoCarriesExactMediaAndEpisodeContext() {
        val request = ResolveRequest(
            link = "addon:" + "a".repeat(32), mediaKey = "tmdb-tv-202-s2-e3", title = "Fixture",
            type = "show", seasonNumber = 2, episodeNumber = 3, tmdbId = 202
        )
        val json = gson.toJsonTree(request).asJsonObject
        assertEquals(202, json["tmdbId"].asInt)
        assertEquals(request.link, json["link"].asString)
        assertEquals("tmdb-tv-202-s2-e3", json["mediaKey"].asString)
        assertEquals(2, json["seasonNumber"].asInt)
        assertEquals(3, json["episodeNumber"].asInt)
        assertTrue(json["remember"].asBoolean)
    }
}

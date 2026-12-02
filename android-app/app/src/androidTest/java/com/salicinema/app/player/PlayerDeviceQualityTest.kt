package com.salicinema.app.player

import com.salicinema.app.PlayerTestActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.hasText
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.swipe
import androidx.test.platform.app.InstrumentationRegistry
import com.salicinema.app.data.PlaybackMedia
import com.salicinema.app.data.PlaybackSubtitleTrack
import com.salicinema.app.data.SegmentPlaybackResponse
import com.salicinema.app.ui.screens.PlayerScreen
import com.salicinema.app.ui.screens.PlayerTestTags
import com.salicinema.app.ui.theme.SaliCinemaTheme
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okio.Buffer
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference

class PlayerDeviceQualityTest {
    @get:Rule
    val composeRule = createAndroidComposeRule<PlayerTestActivity>()

    private lateinit var server: MockWebServer
    private lateinit var videoBytes: ByteArray
    private lateinit var segmentAssets: Map<String, ByteArray>
    private val failMediaRequests = AtomicInteger(0)
    private val latestPositionMs = AtomicLong(0L)
    private val latestMediaAuthorization = AtomicReference<String>("")
    private val latestDiagnosticsAuthorization = AtomicReference<String>("")

    @Before
    fun setUp() {
        val assets = InstrumentationRegistry.getInstrumentation().context.assets
        videoBytes = assets
            .open("player-fixture.mp4")
            .use { it.readBytes() }
        segmentAssets = assets.list("segment-fixture")
            .orEmpty()
            .associateWith { name ->
                assets.open("segment-fixture/$name").use { it.readBytes() }
            }
        server = MockWebServer().apply {
            dispatcher = FixtureDispatcher(
                videoBytes,
                segmentAssets,
                failMediaRequests,
                latestMediaAuthorization,
                latestDiagnosticsAuthorization
            )
            start()
        }
        latestPositionMs.set(0L)
        latestMediaAuthorization.set("")
        latestDiagnosticsAuthorization.set("")
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    @Test
    fun startupAndConsecutiveTenSecondSeeksReachTheRequestedTimeline() {
        setPlayerContent()
        waitUntilReady()
        val initial = latestPositionMs.get()

        ensureControlsVisible()
        composeRule.onNodeWithTag(PlayerTestTags.SeekForward).performClick()
        composeRule.onNodeWithTag(PlayerTestTags.SeekForward).performClick()

        composeRule.waitUntil(timeoutMillis = 12_000) {
            latestPositionMs.get() >= initial + 17_000 && !hasNode(PlayerTestTags.Buffering)
        }
        assertTrue("Seek sonrasında oynatıcı hataya düştü.", !hasNode(PlayerTestTags.Error))
    }

    @Test
    fun largeTimelineScrubCompletesWithoutReturningToTheOldPosition() {
        setPlayerContent()
        waitUntilReady()
        ensureControlsVisible()

        composeRule.onNodeWithTag(PlayerTestTags.Timeline).performTouchInput {
            swipe(
                start = Offset(width * 0.1f, centerY),
                end = Offset(width * 0.88f, centerY),
                durationMillis = 700
            )
        }

        composeRule.waitUntil(timeoutMillis = 15_000) {
            latestPositionMs.get() >= 50_000 && !hasNode(PlayerTestTags.Buffering)
        }
        assertTrue("Büyük atlama sonrasında oynatıcı hataya düştü.", !hasNode(PlayerTestTags.Error))
    }

    @Test
    fun cmafForegroundStartupAndSeekStayOnTheRequestedTimeline() {
        setPlayerContent(segmentMode = true)
        waitUntilReady(timeoutMs = 20_000)
        val initial = latestPositionMs.get()

        ensureControlsVisible()
        composeRule.onNodeWithTag(PlayerTestTags.SeekForward).performClick()
        composeRule.onNodeWithTag(PlayerTestTags.SeekForward).performClick()

        composeRule.waitUntil(timeoutMillis = 15_000) {
            latestPositionMs.get() >= initial + 17_000 && !hasNode(PlayerTestTags.Buffering)
        }
        assertTrue("CMAF seek sonrasında oynatıcı hataya düştü.", !hasNode(PlayerTestTags.Error))
    }

    @Test
    fun embeddedAudioAndExternalSubtitleTracksRemainUsable() {
        setPlayerContent()
        waitUntilReady()
        ensureControlsVisible()
        composeRule.onNodeWithTag(PlayerTestTags.Tracks).performClick()

        composeRule.waitUntil(timeoutMillis = 8_000) {
            composeRule.onAllNodesWithText("Türkçe", substring = true).fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithText("Türkçe", substring = true).performClick()
        composeRule.waitUntil(timeoutMillis = 8_000) { !hasNode(PlayerTestTags.Buffering) }
        assertTrue("Ses değişimi decoder hatası üretti.", !hasNode(PlayerTestTags.Error))
        composeRule.onNodeWithTag("player-track-list", useUnmergedTree = true).performScrollToNode(hasText("TR Test", substring = true))
        composeRule.onNodeWithText("TR Test", substring = true).performClick()
        composeRule.waitUntil(timeoutMillis = 8_000) { !hasNode(PlayerTestTags.Buffering) }
        assertTrue("Altyazı seçimi oynatıcı hatası üretti.", !hasNode(PlayerTestTags.Error))
    }

    @Test
    fun transientConnectionFailureRecoversAutomatically() {
        failMediaRequests.set(2)
        setPlayerContent()

        waitUntilReady(timeoutMs = 20_000)
        assertTrue("Tekrar dene bağlantıyı toparlayamadı.", !hasNode(PlayerTestTags.Error))
    }

    @Test
    fun pairingTokenIsAttachedToMediaAndDiagnosticsRequests() {
        setPlayerContent(authorizationToken = "device-test-token")
        waitUntilReady()

        composeRule.waitUntil(timeoutMillis = 8_000) {
            latestMediaAuthorization.get() == "Bearer device-test-token" &&
                latestDiagnosticsAuthorization.get() == "Bearer device-test-token"
        }
    }

    @Test
    fun localContentUriPlaysSeeksAndLoadsSubtitlesWithoutNetwork() {
        setPlayerContent(contentMode = true)
        waitUntilReady()
        assertTrue("Yerel devam noktası açılmadı", latestPositionMs.get() >= 15000)
        ensureControlsVisible()
        composeRule.onNodeWithTag(PlayerTestTags.SeekForward).performClick()
        composeRule.waitUntil(timeoutMillis = 15000) { latestPositionMs.get() >= 25000 && !hasNode(PlayerTestTags.Buffering) }
        ensureControlsVisible()
        composeRule.onNodeWithTag(PlayerTestTags.Tracks).performClick()
        composeRule.onNodeWithTag("player-track-list", useUnmergedTree = true).performScrollToNode(hasText("TR Test", substring = true))
        composeRule.onNodeWithText("TR Test", substring = true).performClick()
        assertTrue("Yerel dosya ağ isteği yaptı", server.requestCount == 0)
        assertTrue("Yerel oynatıcı hata verdi", !hasNode(PlayerTestTags.Error))
    }

    private fun setPlayerContent(authorizationToken: String = "", segmentMode: Boolean = false, contentMode: Boolean = false) {
        val cache = java.io.File(composeRule.activity.cacheDir, "updates").apply { mkdirs() }
        val localVideo = java.io.File(cache, "fixture.mp4").apply { if (contentMode) writeBytes(videoBytes) }
        val localSub = java.io.File(cache, "fixture.vtt").apply { if (contentMode) writeText("WEBVTT\n\n00:00:00.000 --> 00:00:59.000\nYerel altyazı\n") }

        val media = PlaybackMedia(
            title = "Sali Player Quality Fixture",
            subtitle = "Cihaz testi",
            streamUrl = if (contentMode) androidx.core.content.FileProvider.getUriForFile(composeRule.activity, "com.salicinema.app.updates", localVideo).toString() else server.url("/fixture.mp4").toString(),
            resumePositionMs = if (contentMode) 15000 else 0,
            subtitleTracks = listOf(
                PlaybackSubtitleTrack(
                    id = "test-tr",
                    label = "TR Test",
                    language = "tr",
                    url = if (contentMode) android.net.Uri.fromFile(localSub).toString() else server.url("/subtitle.vtt").toString()
                )
            ),
            durationMs = 60_000,
            mediaKey = "android-player-quality-fixture",
            sessionId = if (segmentMode) "segment-fixture-session" else "",
            authorizationToken = authorizationToken
        )
        composeRule.setContent {
            SaliCinemaTheme {
                PlayerScreen(
                    media = media,
                    onProgress = { position, _ -> latestPositionMs.set(position) },
                    onSeekRequested = {},
                    onPrepareSegment = { targetMs, _, _ ->
                        if (segmentMode) {
                            SegmentPlaybackResponse(
                                ok = true,
                                playbackId = "segment-fixture-playback",
                                playlistUrl = server.url("/segment/index.m3u8").toString(),
                                readySegments = 30,
                                readySeconds = 60.0,
                                requestedTarget = targetMs / 1_000.0,
                                timelineOffset = 0.0,
                                localTarget = targetMs / 1_000.0,
                                resolvedAbsoluteTarget = targetMs / 1_000.0,
                                prepareMs = 1L
                            )
                        } else {
                            SegmentPlaybackResponse(error = "fixture-direct")
                        }
                    },
                    onStopSegment = {},
                    onImportSubtitle = { _, _ -> error("Bu senaryoda dosya seçici açılmaz.") },
                    onBack = {}
                )
            }
        }
    }

    private fun waitUntilReady(timeoutMs: Long = 15_000) {
        composeRule.waitUntil(timeoutMillis = timeoutMs) {
            latestPositionMs.get() > 250 && !hasNode(PlayerTestTags.Buffering)
        }
        assertTrue("Oynatıcı zaman çizelgesini ilerletmedi.", latestPositionMs.get() > 250)
    }

    private fun ensureControlsVisible() {
        if (!hasNode(PlayerTestTags.SeekForward)) {
            composeRule.onNodeWithTag(PlayerTestTags.Root).performClick()
            composeRule.waitUntil(timeoutMillis = 3_000) { hasNode(PlayerTestTags.SeekForward) }
        }
    }

    private fun hasNode(tag: String): Boolean =
        composeRule.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()
}

private class FixtureDispatcher(
    private val video: ByteArray,
    private val segmentAssets: Map<String, ByteArray>,
    private val failMediaRequests: AtomicInteger,
    private val latestMediaAuthorization: AtomicReference<String>,
    private val latestDiagnosticsAuthorization: AtomicReference<String>
) : Dispatcher() {
    override fun dispatch(request: RecordedRequest): MockResponse {
        return when {
            request.path == "/api/mobile/playback-diagnostics" -> {
                latestDiagnosticsAuthorization.set(request.getHeader("Authorization").orEmpty())
                MockResponse().setResponseCode(200).setBody("{\"ok\":true}")
            }
            request.path == "/subtitle.vtt" -> MockResponse()
                .setResponseCode(200)
                .setHeader("Content-Type", "text/vtt; charset=utf-8")
                .setBody(
                    """WEBVTT

00:00:00.000 --> 00:00:10.000
TR Test başlangıç

00:00:20.000 --> 00:00:35.000
TR Test seek sonrası

00:00:50.000 --> 00:00:59.500
TR Test final
"""
                )
            request.path == "/fixture.mp4" -> {
                latestMediaAuthorization.set(request.getHeader("Authorization").orEmpty())
                mediaResponse(request)
            }
            request.path?.startsWith("/segment/") == true -> {
                val name = request.path!!.substringAfterLast('/')
                val content = segmentAssets[name] ?: return MockResponse().setResponseCode(404)
                MockResponse()
                    .setResponseCode(200)
                    .setHeader(
                        "Content-Type",
                        if (name.endsWith(".m3u8")) "application/vnd.apple.mpegurl" else "video/mp4"
                    )
                    .setHeader("Content-Length", content.size)
                    .setBody(Buffer().write(content))
            }
            else -> MockResponse().setResponseCode(404)
        }
    }

    private fun mediaResponse(request: RecordedRequest): MockResponse {
        if (failMediaRequests.getAndUpdate { value -> (value - 1).coerceAtLeast(0) } > 0) {
            return MockResponse().setResponseCode(503).setBody("temporary fixture failure")
        }
        val range = request.getHeader("Range")
        if (request.method == "HEAD") {
            return MockResponse()
                .setResponseCode(200)
                .setHeader("Accept-Ranges", "bytes")
                .setHeader("Content-Type", "video/mp4")
                .setHeader("Content-Length", video.size)
        }
        if (range.isNullOrBlank()) {
            return MockResponse()
                .setResponseCode(200)
                .setHeader("Accept-Ranges", "bytes")
                .setHeader("Content-Type", "video/mp4")
                .setBody(Buffer().write(video))
        }

        val match = Regex("bytes=(\\d*)-(\\d*)").matchEntire(range)
            ?: return MockResponse().setResponseCode(416)
        val requestedStart = match.groupValues[1].toLongOrNull()
        val requestedEnd = match.groupValues[2].toLongOrNull()
        val start: Int
        val end: Int
        if (requestedStart == null && requestedEnd != null) {
            val suffix = requestedEnd.coerceAtMost(video.size.toLong()).toInt()
            start = video.size - suffix
            end = video.lastIndex
        } else {
            start = (requestedStart ?: 0L).coerceIn(0L, video.lastIndex.toLong()).toInt()
            end = (requestedEnd ?: video.lastIndex.toLong()).coerceIn(start.toLong(), video.lastIndex.toLong()).toInt()
        }
        val count = end - start + 1
        return MockResponse()
            .setResponseCode(206)
            .setHeader("Accept-Ranges", "bytes")
            .setHeader("Content-Type", "video/mp4")
            .setHeader("Content-Length", count)
            .setHeader("Content-Range", "bytes $start-$end/${video.size}")
            .setBody(Buffer().write(video, start, count))
    }
}

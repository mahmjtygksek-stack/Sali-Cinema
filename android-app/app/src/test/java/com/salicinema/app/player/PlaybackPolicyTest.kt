package com.salicinema.app.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PlaybackPolicyTest {
    @Test
    fun segmentForwardSeekInsideRealBufferStaysInCurrentSession() {
        val decision = decideSeek(
            SeekContext(
                path = PlaybackPath.Segment,
                requestedTargetMs = 40_000,
                durationMs = 1_200_000,
                timelineOffsetMs = 20_000,
                localCurrentMs = 10_000,
                localBufferedMs = 25_000,
                backBufferMs = 45_000
            )
        )

        assertEquals(SeekAction.SeekCurrentMedia, decision.action)
        assertEquals(20_000, decision.localTargetMs)
        assertFalse(decision.shouldShowBuffering)
    }

    @Test
    fun segmentForwardSeekPastDownloadedEdgeCreatesFreshSession() {
        val decision = decideSeek(
            SeekContext(
                path = PlaybackPath.Segment,
                requestedTargetMs = 180_000,
                durationMs = 1_200_000,
                timelineOffsetMs = 20_000,
                localCurrentMs = 10_000,
                localBufferedMs = 25_000,
                backBufferMs = 45_000
            )
        )

        assertEquals(SeekAction.PrepareSegment, decision.action)
        assertTrue(decision.shouldShowBuffering)
    }

    @Test
    fun segmentTenSecondBackSeekUsesBackBuffer() {
        val decision = decideSeek(
            SeekContext(
                path = PlaybackPath.Segment,
                requestedTargetMs = 50_000,
                durationMs = 1_200_000,
                timelineOffsetMs = 20_000,
                localCurrentMs = 40_000,
                localBufferedMs = 60_000,
                backBufferMs = 45_000
            )
        )

        assertEquals(SeekAction.SeekCurrentMedia, decision.action)
        assertEquals(30_000, decision.localTargetMs)
    }

    @Test
    fun compatibilityStreamReopensForTargetBeforeItsVirtualOrigin() {
        val decision = decideSeek(
            SeekContext(
                path = PlaybackPath.AudioCompatibility,
                requestedTargetMs = 50_000,
                durationMs = 1_200_000,
                timelineOffsetMs = 90_000,
                localCurrentMs = 12_000,
                localBufferedMs = 30_000,
                backBufferMs = 45_000
            )
        )

        assertEquals(SeekAction.ReopenAudioCompatibility, decision.action)
        assertEquals(0, decision.localTargetMs)
    }

    @Test
    fun compatibilityTenSecondBackSeekStaysInCurrentStream() {
        val decision = decideSeek(
            SeekContext(
                path = PlaybackPath.AudioCompatibility,
                requestedTargetMs = 110_000,
                durationMs = 1_200_000,
                timelineOffsetMs = 90_000,
                localCurrentMs = 30_000,
                localBufferedMs = 50_000,
                backBufferMs = 45_000
            )
        )

        assertEquals(SeekAction.SeekCurrentMedia, decision.action)
        assertEquals(20_000, decision.localTargetMs)
    }

    @Test
    fun virtualTimelineNeverLosesSegmentOffset() {
        assertEquals(
            185_500,
            absoluteTimelinePosition(PlaybackPath.Segment, 180_000, 5_500, 1_200_000)
        )
        assertEquals(
            185_500,
            absoluteTimelinePosition(PlaybackPath.AudioCompatibility, 180_000, 5_500, 1_200_000)
        )
        assertEquals(
            5_500,
            absoluteTimelinePosition(PlaybackPath.Direct, 180_000, 5_500, 1_200_000)
        )
    }

    @Test
    fun decoderFallbackOnlyRunsOnceOnDirectPlayback() {
        assertTrue(
            shouldUseAudioCompatibilityFallback(
                "ERROR_CODE_DECODER_INIT_FAILED",
                PlaybackPath.Direct,
                recoveryAlreadyAttempted = false,
                hasFallbackTrack = true,
                hasCompatibilityUrl = true
            )
        )
        assertFalse(
            shouldUseAudioCompatibilityFallback(
                "ERROR_CODE_DECODER_INIT_FAILED",
                PlaybackPath.AudioCompatibility,
                recoveryAlreadyAttempted = false,
                hasFallbackTrack = true,
                hasCompatibilityUrl = true
            )
        )
        assertFalse(
            shouldUseAudioCompatibilityFallback(
                "ERROR_CODE_DECODER_INIT_FAILED",
                PlaybackPath.Direct,
                recoveryAlreadyAttempted = true,
                hasFallbackTrack = true,
                hasCompatibilityUrl = true
            )
        )
    }

    @Test
    fun onlyNetworkAndHttpFailuresUseAutomaticRetry() {
        assertTrue(isTransientPlaybackError("ERROR_CODE_IO_NETWORK_CONNECTION_FAILED"))
        assertTrue(isTransientPlaybackError("ERROR_CODE_IO_BAD_HTTP_STATUS", 503))
        assertTrue(isTransientPlaybackError("ERROR_CODE_IO_BAD_HTTP_STATUS", 429))
        assertFalse(isTransientPlaybackError("ERROR_CODE_IO_BAD_HTTP_STATUS", 401))
        assertFalse(isTransientPlaybackError("ERROR_CODE_IO_BAD_HTTP_STATUS", 404))
        assertFalse(isTransientPlaybackError("ERROR_CODE_IO_BAD_HTTP_STATUS"))
        assertTrue(isTransientPlaybackError("ERROR_CODE_TIMEOUT"))
        assertFalse(isTransientPlaybackError("ERROR_CODE_DECODER_INIT_FAILED"))
        assertFalse(isTransientPlaybackError("ERROR_CODE_PARSING_CONTAINER_MALFORMED"))
    }

    @Test
    fun unknownDurationDoesNotCollapseSeekOrTimelineToOneMillisecond() {
        val decision = decideSeek(
            SeekContext(
                path = PlaybackPath.Segment,
                requestedTargetMs = 180_000,
                durationMs = 0,
                timelineOffsetMs = 0,
                localCurrentMs = 0,
                localBufferedMs = 0,
                backBufferMs = 45_000
            )
        )

        assertEquals(180_000, decision.boundedTargetMs)
        assertEquals(185_500, absoluteTimelinePosition(PlaybackPath.Segment, 180_000, 5_500, 0))
    }

    @Test
    fun directSeekInsideBufferDoesNotShowBlockingSpinner() {
        val decision = decideSeek(
            SeekContext(
                path = PlaybackPath.Direct,
                requestedTargetMs = 35_000,
                durationMs = 1_200_000,
                timelineOffsetMs = 0,
                localCurrentMs = 30_000,
                localBufferedMs = 50_000,
                backBufferMs = 45_000
            )
        )

        assertEquals(SeekAction.SeekCurrentMedia, decision.action)
        assertFalse(decision.shouldShowBuffering)
    }

    @Test
    fun backendAudioIndexIsNotMistakenForMedia3Ordinal() {
        assertEquals(1, media3AudioOrdinal(listOf(1, 4, 7), 4))
        assertEquals(null, media3AudioOrdinal(listOf(1, 4, 7), 9))
    }
}

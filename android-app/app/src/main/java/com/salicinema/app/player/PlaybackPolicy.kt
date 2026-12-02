package com.salicinema.app.player

import kotlin.math.max

enum class PlaybackPath {
    Segment,
    AudioCompatibility,
    Direct
}

enum class SeekAction {
    SeekCurrentMedia,
    PrepareSegment,
    ReopenAudioCompatibility,
    SeekDirectRange
}

data class SeekDecision(
    val action: SeekAction,
    val boundedTargetMs: Long,
    val localTargetMs: Long,
    val shouldShowBuffering: Boolean
)

data class SeekContext(
    val path: PlaybackPath,
    val requestedTargetMs: Long,
    val durationMs: Long,
    val timelineOffsetMs: Long,
    val localCurrentMs: Long,
    val localBufferedMs: Long,
    val backBufferMs: Long,
    val forwardSafetyMs: Long = 250L
)

fun decideSeek(context: SeekContext): SeekDecision {
    val bounded = boundTimelinePosition(context.requestedTargetMs, context.durationMs)
    val localTarget = bounded - context.timelineOffsetMs
    val localCurrent = context.localCurrentMs.coerceAtLeast(0L)
    val buffered = context.localBufferedMs.coerceAtLeast(localCurrent)
    val backStart = max(0L, localCurrent - context.backBufferMs.coerceAtLeast(0L))
    val bufferedForwardEnd = max(localCurrent, buffered - context.forwardSafetyMs.coerceAtLeast(0L))
    val isLocal = localTarget >= backStart && localTarget <= bufferedForwardEnd

    return when (context.path) {
        PlaybackPath.Segment -> if (isLocal) {
            SeekDecision(SeekAction.SeekCurrentMedia, bounded, localTarget, localTarget > bufferedForwardEnd)
        } else {
            SeekDecision(SeekAction.PrepareSegment, bounded, localTarget, true)
        }

        PlaybackPath.AudioCompatibility -> if (isLocal && localTarget >= 0L) {
            SeekDecision(SeekAction.SeekCurrentMedia, bounded, localTarget, false)
        } else {
            SeekDecision(SeekAction.ReopenAudioCompatibility, bounded, 0L, true)
        }

        PlaybackPath.Direct -> if (isLocal) {
            SeekDecision(SeekAction.SeekCurrentMedia, bounded, bounded, false)
        } else {
            SeekDecision(SeekAction.SeekDirectRange, bounded, bounded, true)
        }
    }
}

/**
 * Catalog runtimes are hints and may legitimately be zero while Media3 is still
 * reading the container. Unknown duration must not collapse every seek to 1 ms.
 */
fun boundTimelinePosition(positionMs: Long, durationMs: Long): Long =
    if (durationMs > 0L) positionMs.coerceIn(0L, durationMs)
    else positionMs.coerceAtLeast(0L)

fun absoluteTimelinePosition(
    path: PlaybackPath,
    timelineOffsetMs: Long,
    playerPositionMs: Long,
    durationMs: Long
): Long {
    val absolute = when (path) {
        PlaybackPath.Segment,
        PlaybackPath.AudioCompatibility -> timelineOffsetMs + playerPositionMs.coerceAtLeast(0L)
        PlaybackPath.Direct -> playerPositionMs.coerceAtLeast(0L)
    }
    return boundTimelinePosition(absolute, durationMs)
}

fun shouldUseAudioCompatibilityFallback(
    errorCodeName: String,
    path: PlaybackPath,
    recoveryAlreadyAttempted: Boolean,
    hasFallbackTrack: Boolean,
    hasCompatibilityUrl: Boolean
): Boolean {
    val decoderFailure = errorCodeName.contains("DECODER_INIT_FAILED", ignoreCase = true) ||
        errorCodeName.contains("DECODING_FORMAT_UNSUPPORTED", ignoreCase = true)
    return decoderFailure &&
        path == PlaybackPath.Direct &&
        !recoveryAlreadyAttempted &&
        hasFallbackTrack &&
        hasCompatibilityUrl
}

fun isRetryableHttpStatus(statusCode: Int): Boolean = statusCode in setOf(
    408, 425, 429, 500, 502, 503, 504
)

/** Maps a backend ffprobe stream index to Media3's zero-based audio ordinal. */
fun media3AudioOrdinal(backendStreamIndexes: List<Int>, selectedStreamIndex: Int): Int? =
    backendStreamIndexes.indexOf(selectedStreamIndex).takeIf { it >= 0 }

fun isTransientPlaybackError(errorCodeName: String, httpStatusCode: Int? = null): Boolean {
    val normalized = errorCodeName.uppercase()
    if (normalized.contains("IO_BAD_HTTP_STATUS")) {
        return httpStatusCode?.let(::isRetryableHttpStatus) == true
    }
    return normalized.contains("IO_NETWORK") ||
        normalized.contains("NETWORK_CONNECTION_TIMEOUT") ||
        normalized.contains("IO_UNSPECIFIED") ||
        normalized.contains("TIMEOUT")
}

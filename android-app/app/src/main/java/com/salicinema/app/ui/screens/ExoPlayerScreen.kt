package com.salicinema.app.ui.screens

import android.app.Activity
import android.annotation.SuppressLint
import android.content.Context
import android.content.ContextWrapper
import android.content.BroadcastReceiver
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ActivityInfo
import android.media.AudioManager
import android.database.Cursor
import android.net.Uri
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.SystemClock
import android.provider.OpenableColumns
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowCompat
import androidx.core.content.ContextCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.SeekParameters
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import com.salicinema.app.data.PlaybackMedia
import com.salicinema.app.data.SegmentAudioVariant
import com.salicinema.app.data.SegmentPlaybackResponse
import com.salicinema.app.player.PlaybackPath
import com.salicinema.app.player.PlaybackDiagnostics
import com.salicinema.app.player.PendingPlaybackDiagnostic
import com.salicinema.app.player.SeekAction
import com.salicinema.app.player.SeekContext
import com.salicinema.app.player.absoluteTimelinePosition
import com.salicinema.app.player.boundTimelinePosition
import com.salicinema.app.player.decideSeek
import com.salicinema.app.player.isTransientPlaybackError
import com.salicinema.app.player.media3AudioOrdinal
import com.salicinema.app.player.shouldUseAudioCompatibilityFallback
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction
import java.nio.charset.Charset
import java.util.concurrent.atomic.AtomicLong
import kotlin.math.max
import android.view.WindowManager
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner

private const val EXO_SEEK_STEP_MS = 10_000L
private const val EXO_CONTROL_HIDE_MS = 4_500L
private const val EXO_SEGMENT_BACK_BUFFER_MS = 45_000L
private const val EXO_PROGRESS_REPORT_INTERVAL_MS = 10_000L
private val ExoAccent = Color(0xFFE50914)

@Composable
@SuppressLint("UnsafeOptInUsageError")
fun PlayerScreen(
    media: PlaybackMedia?,
    onProgress: (positionMs: Long, durationMs: Long) -> Unit,
    onSeekRequested: (targetMs: Long) -> Unit,
    onPrepareSegment: suspend (targetMs: Long, audioStreamIndex: Int?, operationKind: String) -> SegmentPlaybackResponse,
    onStopSegment: (playbackId: String) -> Unit,
    onImportSubtitle: suspend (content: String, fileName: String) -> com.salicinema.app.data.PlaybackSubtitleTrack,
    onBack: () -> Unit
) {
    if (media == null) {
        Box(Modifier.fillMaxSize().background(Color.Black), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(color = ExoAccent)
        }
        return
    }

    val context = LocalContext.current
    val activity = remember(context) { context.findExoActivity() }
    val lifecycleOwner = LocalLifecycleOwner.current
    val coroutineScope = rememberCoroutineScope()
    val latestMedia by rememberUpdatedState(media)
    var controlsVisible by remember(media.streamUrl) { mutableStateOf(true) }
    var controlsNonce by remember(media.streamUrl) { mutableIntStateOf(0) }
    var activePanel by remember(media.streamUrl) { mutableStateOf(VlcPanelType.None) }
    var isPlaying by remember(media.streamUrl) { mutableStateOf(false) }
    var isBuffering by remember(media.streamUrl) { mutableStateOf(true) }
    var errorMessage by remember(media.streamUrl) { mutableStateOf<String?>(null) }
    var positionMs by remember(media.streamUrl) { mutableLongStateOf(media.resumePositionMs.coerceAtLeast(0L)) }
    var durationMs by remember(media.streamUrl) { mutableLongStateOf(media.durationMs.coerceAtLeast(0L)) }
    var lastProgressReportElapsedMs by remember(media.streamUrl) {
        mutableLongStateOf(SystemClock.elapsedRealtime() - EXO_PROGRESS_REPORT_INTERVAL_MS)
    }
    var timelineOffsetMs by remember(media.streamUrl) { mutableLongStateOf(0L) }
    var scrubPositionMs by remember(media.streamUrl) { mutableLongStateOf(positionMs) }
    var isScrubbing by remember(media.streamUrl) { mutableStateOf(false) }
    var playbackSpeed by remember(media.streamUrl) { mutableStateOf(1f) }
    var aspectModeIndex by remember(media.streamUrl) { mutableIntStateOf(0) }
    var audioTracks by remember(media.streamUrl) { mutableStateOf(emptyList<VlcTrackOption>()) }
    var subtitleTracks by remember(media.streamUrl) { mutableStateOf(emptyList<VlcTrackOption>()) }
    var usingAudioCompatibility by remember(media.streamUrl) { mutableStateOf(media.isTranscodedAudio) }
    var selectedAudioStreamIndex by rememberSaveable(media.mediaKey, media.streamUrl) {
        mutableStateOf(
            (media.audioTracks.firstOrNull { it.isDefault } ?: media.audioTracks.firstOrNull())?.streamIndex
        )
    }
    var pendingSegmentAudioHlsIndex by remember(media.streamUrl) { mutableStateOf<Int?>(null) }
    var decoderRecoveryAttempted by remember(media.streamUrl) { mutableStateOf(false) }
    var usingSegmentPlayback by remember(media.streamUrl) { mutableStateOf(false) }
    var segmentPlaybackId by remember(media.streamUrl) { mutableStateOf("") }
    var segmentPlaylistUrl by remember(media.streamUrl) { mutableStateOf("") }
    var segmentAudioVariants by remember(media.streamUrl) { mutableStateOf(emptyList<SegmentAudioVariant>()) }
    var segmentRequestId by remember(media.streamUrl) { mutableIntStateOf(0) }
    var segmentPrepareJob by remember(media.streamUrl) { mutableStateOf<Job?>(null) }
    var subtitleImporting by remember(media.streamUrl) { mutableStateOf(false) }
    var pendingDiagnostic by remember(media.streamUrl) { mutableStateOf<PendingPlaybackDiagnostic?>(null) }
    var networkRecoveryAttempts by remember(media.streamUrl) { mutableIntStateOf(0) }
    var networkAvailable by remember(media.streamUrl) { mutableStateOf(true) }
    var networkWasLost by remember(media.streamUrl) { mutableStateOf(false) }
    var networkRecoveryJob by remember(media.streamUrl) { mutableStateOf<Job?>(null) }
    var userWantsPlay by rememberSaveable(media.mediaKey, media.streamUrl) { mutableStateOf(true) }
    var pausedByLifecycle by remember(media.streamUrl) { mutableStateOf(false) }
    val latestSegmentPlaybackId by rememberUpdatedState(segmentPlaybackId)
    val seekAnchorMs = remember(media.streamUrl) {
        AtomicLong(media.resumePositionMs.coerceAtLeast(0L))
    }

    val player = remember(media.streamUrl, media.authorizationToken) {
        val httpFactory = DefaultHttpDataSource.Factory()
            // Media always stays behind Sali Cinema's local backend.  Refuse
            // cross-protocol redirects so the paired-device token can never
            // be forwarded to an arbitrary upstream host.
            .setAllowCrossProtocolRedirects(false)
            .setConnectTimeoutMs(15_000)
            .setReadTimeoutMs(30_000)
            .setUserAgent("SaliCinema-Android-Media3")
            .apply {
                if (media.authorizationToken.isNotBlank()) {
                    setDefaultRequestProperties(
                        mapOf("Authorization" to "Bearer ${media.authorizationToken}")
                    )
                }
            }
        val loadControl = DefaultLoadControl.Builder()
            // Playback may start after 0.5 s, but keep at least twenty seconds
            // ahead so the phone's +/-10 s controls stay inside Media3's own
            // buffer instead of reopening the remote REMUX stream.
            .setBufferDurationsMs(20_000, 45_000, 500, 1_000)
            .setBackBuffer(EXO_SEGMENT_BACK_BUFFER_MS.toInt(), true)
            .setPrioritizeTimeOverSizeThresholds(true)
            .build()
        ExoPlayer.Builder(context.applicationContext)
            .setMediaSourceFactory(DefaultMediaSourceFactory(androidx.media3.datasource.DefaultDataSource.Factory(context, httpFactory)))
            .setLoadControl(loadControl)
            .build()
            .apply { setSeekParameters(SeekParameters.CLOSEST_SYNC) }
    }

    fun revealControls() {
        controlsVisible = true
        controlsNonce += 1
    }

    val subtitlePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri == null || subtitleImporting) return@rememberLauncherForActivityResult
        coroutineScope.launch {
            subtitleImporting = true
            try {
                val document = withContext(Dispatchers.IO) {
                    readSubtitleDocument(context, uri)
                }
                onImportSubtitle(document.content, document.fileName)
                activePanel = VlcPanelType.None
                Toast.makeText(context, "${document.originalName} eklendi", Toast.LENGTH_SHORT).show()
                revealControls()
            } catch (error: Throwable) {
                Toast.makeText(
                    context,
                    error.message ?: "Altyazı eklenemedi.",
                    Toast.LENGTH_LONG
                ).show()
            } finally {
                subtitleImporting = false
            }
        }
    }

    fun refreshTracks(tracks: Tracks = player.currentTracks) {
        var audioId = 0
        var subtitleId = 0
        val nextAudio = if (latestMedia.audioTracks.isNotEmpty()) {
            latestMedia.audioTracks.map { track ->
                VlcTrackOption(
                    id = track.streamIndex,
                    label = track.label,
                    selected = track.streamIndex == selectedAudioStreamIndex
                )
            }.toMutableList()
        } else {
            mutableListOf()
        }
        val nextSubtitles = mutableListOf(VlcTrackOption(-1, "Kapalı", tracks.groups.none { it.type == C.TRACK_TYPE_TEXT && it.isSelected }))
        tracks.groups.forEach { group ->
            for (index in 0 until group.length) {
                val format = group.getTrackFormat(index)
                val label = listOfNotNull(
                    format.label?.takeIf { it.isNotBlank() },
                    format.language?.takeIf { it.isNotBlank() }?.let { language ->
                        when (language.lowercase(java.util.Locale.ROOT)) {
                            "tr", "tur" -> "Türkçe"
                            "en", "eng" -> "İngilizce"
                            else -> java.util.Locale.forLanguageTag(language).getDisplayLanguage(java.util.Locale.forLanguageTag("tr"))
                        }
                    },
                    format.sampleMimeType?.substringAfter('/')?.uppercase()
                ).distinct().joinToString(" • ").ifBlank {
                    if (group.type == C.TRACK_TYPE_AUDIO) "Ses ${audioId + 1}" else "Altyazı ${subtitleId + 1}"
                }
                when (group.type) {
                    C.TRACK_TYPE_AUDIO -> if (latestMedia.audioTracks.isEmpty() && group.isTrackSupported(index)) {
                        nextAudio += VlcTrackOption(audioId++, label, group.isTrackSelected(index))
                    }
                    C.TRACK_TYPE_TEXT -> nextSubtitles += VlcTrackOption(subtitleId++, label, group.isTrackSelected(index))
                }
            }
        }
        audioTracks = nextAudio
        subtitleTracks = nextSubtitles
    }

    fun selectTrack(trackType: Int, optionId: Int): Boolean {
        if (trackType == C.TRACK_TYPE_TEXT && optionId < 0) {
            player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                .clearOverridesOfType(C.TRACK_TYPE_TEXT)
                .build()
            refreshTracks()
            return true
        }
        var cursor = 0
        player.currentTracks.groups.forEach { group ->
            if (group.type != trackType) return@forEach
            for (index in 0 until group.length) {
                if (trackType == C.TRACK_TYPE_AUDIO && !group.isTrackSupported(index)) continue
                if (cursor == optionId) {
                    player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
                        .setTrackTypeDisabled(trackType, false)
                        .clearOverridesOfType(trackType)
                        .addOverride(TrackSelectionOverride(group.mediaTrackGroup, listOf(index)))
                        .build()
                    refreshTracks()
                    return true
                }
                cursor += 1
            }
        }
        return false
    }

    fun playbackPath(): PlaybackPath = when {
        usingSegmentPlayback -> PlaybackPath.Segment
        usingAudioCompatibility -> PlaybackPath.AudioCompatibility
        else -> PlaybackPath.Direct
    }

    fun currentTimelinePosition(): Long = absoluteTimelinePosition(
        path = playbackPath(),
        timelineOffsetMs = timelineOffsetMs,
        playerPositionMs = player.currentPosition,
        durationMs = durationMs
    )

    fun recordDiagnostic(event: String, details: Map<String, Any?> = emptyMap()) {
        PlaybackDiagnostics.record(
            context = context,
            media = latestMedia,
            event = event,
            positionMs = currentTimelinePosition(),
            durationMs = durationMs,
            path = playbackPath(),
            details = details
        )
    }

    fun absoluteSegmentUrl(path: String): String {
        if (path.startsWith("http://") || path.startsWith("https://")) return path
        val apiMarker = media.streamUrl.indexOf("/api/")
        val origin = if (apiMarker >= 0) media.streamUrl.substring(0, apiMarker) else media.streamUrl.substringBeforeLast('/')
        return origin.trimEnd('/') + "/" + path.trimStart('/')
    }

    fun startProgressiveFallback(targetMs: Long, shouldPlay: Boolean, message: String? = null) {
        val bounded = boundTimelinePosition(targetMs, durationMs)
        usingSegmentPlayback = false
        usingAudioCompatibility = !media.audioTranscodeUrl.isNullOrBlank()
        timelineOffsetMs = if (usingAudioCompatibility) bounded else 0L
        segmentPlaylistUrl = ""
        segmentAudioVariants = emptyList()
        // Keep the fallback playable; a non-fatal segment preparation error
        // must not cover the video with a blocking dialog.
        errorMessage = null
        player.setMediaItem(
            buildExoMediaItem(
                media = media,
                startOffsetMs = if (usingAudioCompatibility) bounded else 0L,
                streamUrlOverride = if (usingAudioCompatibility) media.audioTranscodeUrl!! else media.streamUrl,
                isTranscodedAudioOverride = usingAudioCompatibility,
                audioStreamIndex = selectedAudioStreamIndex
            ),
            if (usingAudioCompatibility) 0L else bounded
        )
        player.prepare()
        player.playWhenReady = shouldPlay
    }

    fun applySegmentPlayback(
        response: SegmentPlaybackResponse,
        requestedTargetMs: Long,
        shouldPlay: Boolean
    ) {
        val playlist = absoluteSegmentUrl(response.playlistUrl)
        val resolvedTargetMs = (response.resolvedAbsoluteTarget * 1_000.0).toLong()
            .takeIf { it >= 0L }
            ?: requestedTargetMs
        val localTargetMs = (response.localTarget * 1_000.0).toLong().coerceAtLeast(0L)
        timelineOffsetMs = (response.timelineOffset * 1_000.0).toLong()
        usingSegmentPlayback = true
        usingAudioCompatibility = false
        segmentPlaybackId = response.playbackId
        segmentPlaylistUrl = playlist
        segmentAudioVariants = response.audioVariants
        pendingSegmentAudioHlsIndex = selectedAudioStreamIndex?.let { selectedStreamIndex ->
            response.audioVariants.firstOrNull { it.streamIndex == selectedStreamIndex }?.hlsIndex
        }
        errorMessage = null
        player.setMediaItem(
            buildExoMediaItem(
                media = latestMedia,
                startOffsetMs = timelineOffsetMs,
                streamUrlOverride = playlist,
                isTranscodedAudioOverride = false,
                audioStreamIndex = null,
                isSegmentPlaylist = true
            ),
            localTargetMs
        )
        player.prepare()
        player.playWhenReady = shouldPlay
        positionMs = boundTimelinePosition(resolvedTargetMs, durationMs)
        scrubPositionMs = positionMs
        seekAnchorMs.set(positionMs)
        isBuffering = true
        revealControls()
    }

    fun prepareSegmentAt(
        targetMs: Long,
        operationKind: String,
        audioStreamIndex: Int? = selectedAudioStreamIndex
    ) {
        val bounded = boundTimelinePosition(targetMs, durationMs)
        val shouldPlay = userWantsPlay && (operationKind == "startup" || player.playWhenReady || isPlaying)
        segmentPrepareJob?.cancel()
        segmentRequestId += 1
        val requestId = segmentRequestId
        positionMs = bounded
        scrubPositionMs = bounded
        seekAnchorMs.set(bounded)
        isBuffering = true
        errorMessage = null
        player.pause()
        pendingDiagnostic = PendingPlaybackDiagnostic(operationKind, bounded, SystemClock.elapsedRealtime())
        recordDiagnostic(
            event = "segment_prepare_started",
            details = mapOf("operation" to operationKind, "targetMs" to bounded, "audioStreamIndex" to audioStreamIndex)
        )
        segmentPrepareJob = coroutineScope.launch {
            try {
                val response = onPrepareSegment(bounded, audioStreamIndex, operationKind)
                if (requestId != segmentRequestId) {
                    if (response.playbackId.isNotBlank()) onStopSegment(response.playbackId)
                    return@launch
                }
                if (!response.ok || response.playbackId.isBlank() || response.playlistUrl.isBlank()) {
                    val detail = response.detail ?: response.error ?: "Segmentli oynatma hazirlanamadi."
                    recordDiagnostic(
                        event = "segment_prepare_fallback",
                        details = mapOf("operation" to operationKind, "targetMs" to bounded, "reason" to detail)
                    )
                    startProgressiveFallback(bounded, shouldPlay, detail)
                    return@launch
                }
                recordDiagnostic(
                    event = "segment_prepare_completed",
                    details = mapOf(
                        "operation" to operationKind,
                        "targetMs" to bounded,
                        "prepareMs" to response.prepareMs,
                        "readySeconds" to response.readySeconds,
                        "snappedFrom" to response.snappedFrom
                    )
                )
                applySegmentPlayback(response, bounded, shouldPlay)
            } catch (_: CancellationException) {
                // A newer seek owns the player now.
            } catch (error: Throwable) {
                if (requestId == segmentRequestId) {
                    recordDiagnostic(
                        event = "segment_prepare_failed",
                        details = mapOf("operation" to operationKind, "targetMs" to bounded, "error" to error.message)
                    )
                    startProgressiveFallback(
                        bounded,
                        shouldPlay,
                        "Hizli oynatma yolu acilamadi: ${error.message ?: "bilinmeyen hata"}"
                    )
                }
            }
        }
    }

    fun selectSegmentAudio(streamIndex: Int) {
        selectedAudioStreamIndex = streamIndex
        val variant = segmentAudioVariants.firstOrNull { it.streamIndex == streamIndex }
        if (variant == null) {
            prepareSegmentAt(currentTimelinePosition(), "audio-switch", streamIndex)
            return
        }
        pendingDiagnostic = PendingPlaybackDiagnostic("audio-switch", currentTimelinePosition(), SystemClock.elapsedRealtime())
        recordDiagnostic("audio_switch_requested", mapOf("streamIndex" to streamIndex, "mode" to "segment-variant"))
        selectTrack(C.TRACK_TYPE_AUDIO, variant.hlsIndex)
        revealControls()
    }

    fun switchToCompatibleAudio(streamIndex: Int, targetMs: Long = currentTimelinePosition()) {
        val compatibilityUrl = latestMedia.audioTranscodeUrl?.takeIf { it.isNotBlank() } ?: return
        val bounded = boundTimelinePosition(targetMs, durationMs)
        val shouldPlay = userWantsPlay && player.playWhenReady
        selectedAudioStreamIndex = streamIndex
        usingSegmentPlayback = false
        usingAudioCompatibility = true
        decoderRecoveryAttempted = true
        timelineOffsetMs = bounded
        errorMessage = null
        isBuffering = true
        pendingDiagnostic = PendingPlaybackDiagnostic("audio-switch", bounded, SystemClock.elapsedRealtime())
        recordDiagnostic("audio_switch_requested", mapOf("streamIndex" to streamIndex, "mode" to "compatibility"))
        player.setMediaItem(
            buildExoMediaItem(
                media = latestMedia,
                startOffsetMs = bounded,
                streamUrlOverride = compatibilityUrl,
                isTranscodedAudioOverride = true,
                audioStreamIndex = streamIndex
            ),
            0L
        )
        player.prepare()
        player.playWhenReady = shouldPlay
        positionMs = bounded
        scrubPositionMs = bounded
        refreshTracks()
        revealControls()
    }

    fun seekTo(targetMs: Long) {
        val decision = decideSeek(
            SeekContext(
                path = playbackPath(),
                requestedTargetMs = targetMs,
                durationMs = durationMs,
                timelineOffsetMs = timelineOffsetMs,
                localCurrentMs = player.currentPosition,
                localBufferedMs = player.bufferedPosition,
                backBufferMs = EXO_SEGMENT_BACK_BUFFER_MS
            )
        )
        val bounded = decision.boundedTargetMs
        // Set this before seekTo/prepare: Media3 may synchronously emit READY.
        // Assigning it afterwards could leave an already-buffered seek spinner stuck.
        isBuffering = decision.shouldShowBuffering
        if (decision.action != SeekAction.PrepareSegment) {
            pendingDiagnostic = PendingPlaybackDiagnostic("seek", bounded, SystemClock.elapsedRealtime())
            recordDiagnostic(
                event = "seek_requested",
                details = mapOf(
                    "targetMs" to bounded,
                    "action" to decision.action.name,
                    "localTargetMs" to decision.localTargetMs,
                    "bufferedMs" to player.bufferedPosition
                )
            )
        }

        when (decision.action) {
            SeekAction.SeekCurrentMedia -> {
                player.seekTo(decision.localTargetMs.coerceAtLeast(0L))
            }
            SeekAction.PrepareSegment -> {
                prepareSegmentAt(bounded, "seek")
                revealControls()
                return
            }
            SeekAction.ReopenAudioCompatibility -> {
                // The AAC compatibility endpoint is generated from the source
                // timestamp. Reopen at the target while preserving one absolute
                // timeline for subtitles, progress and consecutive seek taps.
                val shouldPlay = userWantsPlay && player.playWhenReady
                timelineOffsetMs = bounded
                player.setMediaItem(
                    buildExoMediaItem(
                        media = media,
                        startOffsetMs = bounded,
                        streamUrlOverride = media.audioTranscodeUrl ?: media.streamUrl,
                        isTranscodedAudioOverride = true,
                        audioStreamIndex = selectedAudioStreamIndex
                    ),
                    0L
                )
                player.prepare()
                player.playWhenReady = shouldPlay
            }
            SeekAction.SeekDirectRange -> {
                onSeekRequested(bounded)
                player.seekTo(bounded)
            }
        }
        positionMs = bounded
        scrubPositionMs = bounded
        seekAnchorMs.set(bounded)
        revealControls()
    }

    DisposableEffect(activity) {
        val previousOrientation = activity?.requestedOrientation
        activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        activity?.window?.let { window ->
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            WindowCompat.setDecorFitsSystemWindows(window, false)
            WindowInsetsControllerCompat(window, window.decorView).apply {
                hide(WindowInsetsCompat.Type.systemBars())
                systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        }
        onDispose {
            activity?.requestedOrientation = previousOrientation ?: ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            activity?.window?.let { window ->
                window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                WindowCompat.setDecorFitsSystemWindows(window, true)
                WindowInsetsControllerCompat(window, window.decorView).show(WindowInsetsCompat.Type.systemBars())
            }
        }
    }

    DisposableEffect(context, player, lifecycleOwner) {
        val noisyReceiver = object : BroadcastReceiver() {
            override fun onReceive(receiverContext: Context?, intent: Intent?) {
                if (intent?.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) {
                    userWantsPlay = false
                    pausedByLifecycle = false
                    player.pause()
                    revealControls()
                }
            }
        }
        ContextCompat.registerReceiver(
            context,
            noisyReceiver,
            IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
        val lifecycleObserver = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_STOP -> {
                    if (activity?.isInPictureInPictureMode != true && (player.isPlaying || player.playWhenReady)) {
                        pausedByLifecycle = true
                        player.pause()
                    }
                }
                Lifecycle.Event.ON_START -> {
                    if (pausedByLifecycle && userWantsPlay) {
                        pausedByLifecycle = false
                        player.play()
                    }
                }
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(lifecycleObserver)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(lifecycleObserver)
            runCatching { context.unregisterReceiver(noisyReceiver) }
        }
    }

    DisposableEffect(context, player) {
        val connectivity = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        fun isUsable(network: Network?): Boolean = network != null &&
            connectivity.getNetworkCapabilities(network)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
        networkAvailable = isUsable(connectivity.activeNetwork)
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onLost(network: Network) {
                coroutineScope.launch {
                    networkAvailable = isUsable(connectivity.activeNetwork)
                    if (!networkAvailable) {
                        networkWasLost = true
                        recordDiagnostic("network_lost")
                    }
                }
            }

            override fun onAvailable(network: Network) {
                coroutineScope.launch {
                    networkAvailable = true
                    if (networkWasLost) {
                        networkWasLost = false
                        networkRecoveryAttempts = 0
                        recordDiagnostic("network_restored")
                        if (
                            (player.playbackState == Player.STATE_IDLE || errorMessage != null) &&
                            networkRecoveryJob?.isActive != true
                        ) {
                            errorMessage = null
                            isBuffering = true
                            pendingDiagnostic = PendingPlaybackDiagnostic(
                                "network-restore",
                                currentTimelinePosition(),
                                SystemClock.elapsedRealtime()
                            )
                            player.prepare()
                            player.playWhenReady = userWantsPlay
                        }
                    }
                }
            }
        }
        connectivity.registerDefaultNetworkCallback(callback)
        onDispose { runCatching { connectivity.unregisterNetworkCallback(callback) } }
    }

    DisposableEffect(player, media.streamUrl) {
        val listener = object : Player.Listener {
            override fun onIsPlayingChanged(value: Boolean) {
                isPlaying = value
            }

            override fun onPlaybackStateChanged(state: Int) {
                isBuffering = state == Player.STATE_BUFFERING || state == Player.STATE_IDLE
                if (state == Player.STATE_READY) {
                    networkRecoveryJob = null
                    errorMessage = null
                    networkRecoveryAttempts = 0
                    val actualDuration = player.duration.takeIf { it > 0L } ?: 0L
                    val timelineDuration = if (usingSegmentPlayback) {
                        latestMedia.durationMs.takeIf { it > 0L }
                            ?: (timelineOffsetMs + actualDuration)
                    } else if (usingAudioCompatibility) {
                        timelineOffsetMs + actualDuration
                    } else {
                        actualDuration
                    }
                    durationMs = max(durationMs, timelineDuration)
                    refreshTracks()
                    pendingDiagnostic?.let { pending ->
                        recordDiagnostic(
                            event = "operation_ready",
                            details = mapOf(
                                "operation" to pending.kind,
                                "targetMs" to pending.targetMs,
                                "latencyMs" to (SystemClock.elapsedRealtime() - pending.startedAtElapsedMs).coerceAtLeast(0L),
                                "resolvedPositionMs" to currentTimelinePosition()
                            )
                        )
                        pendingDiagnostic = null
                    }
                }
            }

            override fun onPlayerError(error: PlaybackException) {
                isBuffering = false
                val fallbackTrack = latestMedia.audioTracks.firstOrNull { it.isDefault }
                    ?: latestMedia.audioTracks.firstOrNull()
                if (
                    shouldUseAudioCompatibilityFallback(
                        errorCodeName = error.errorCodeName,
                        path = playbackPath(),
                        recoveryAlreadyAttempted = decoderRecoveryAttempted,
                        hasFallbackTrack = fallbackTrack != null,
                        hasCompatibilityUrl = !latestMedia.audioTranscodeUrl.isNullOrBlank()
                    )
                ) {
                    recordDiagnostic(
                        event = "decoder_fallback_started",
                        details = mapOf("errorCode" to error.errorCodeName, "message" to error.message)
                    )
                    switchToCompatibleAudio(requireNotNull(fallbackTrack).streamIndex, currentTimelinePosition())
                    return
                }
                val httpStatusCode = error.httpStatusCode()
                if (
                    isTransientPlaybackError(error.errorCodeName, httpStatusCode) &&
                    networkRecoveryAttempts < 3 &&
                    networkRecoveryJob?.isActive != true
                ) {
                    networkRecoveryAttempts += 1
                    val attempt = networkRecoveryAttempts
                    val retryDelayMs = 700L * (1L shl (attempt - 1))
                    recordDiagnostic(
                        event = "network_retry_scheduled",
                        details = mapOf(
                            "attempt" to attempt,
                            "delayMs" to retryDelayMs,
                            "networkAvailable" to networkAvailable,
                            "errorCode" to error.errorCodeName,
                            "httpStatusCode" to httpStatusCode
                        )
                    )
                    errorMessage = null
                    isBuffering = true
                    networkRecoveryJob?.cancel()
                    networkRecoveryJob = coroutineScope.launch {
                        delay(retryDelayMs)
                        pendingDiagnostic = PendingPlaybackDiagnostic(
                            "network-retry-$attempt",
                            currentTimelinePosition(),
                            SystemClock.elapsedRealtime()
                        )
                        player.prepare()
                        player.playWhenReady = userWantsPlay
                    }
                    return
                }
                recordDiagnostic(
                    event = "player_error",
                    details = mapOf(
                        "errorCode" to error.errorCodeName,
                        "message" to error.message,
                        "cause" to error.cause?.javaClass?.simpleName
                    )
                )
                errorMessage = "Oynatma hatası: ${error.errorCodeName}"
            }

            override fun onTracksChanged(tracks: Tracks) {
                refreshTracks(tracks)
                pendingSegmentAudioHlsIndex?.let { hlsIndex ->
                    pendingSegmentAudioHlsIndex = null
                    if (!selectTrack(C.TRACK_TYPE_AUDIO, hlsIndex)) {
                        pendingSegmentAudioHlsIndex = hlsIndex
                    }
                }
            }
        }
        player.addListener(listener)

        onDispose {
            val finalPosition = currentTimelinePosition()
            recordDiagnostic("session_closed", mapOf("finalPositionMs" to finalPosition))
            onProgress(finalPosition, durationMs)
            segmentPrepareJob?.cancel()
            networkRecoveryJob?.cancel()
            if (latestSegmentPlaybackId.isNotBlank()) onStopSegment(latestSegmentPlaybackId)
            player.removeListener(listener)
            player.release()
        }
    }

    LaunchedEffect(media.streamUrl) {
        val initialTarget = media.resumePositionMs.coerceAtLeast(0L)
        seekAnchorMs.set(initialTarget)
        recordDiagnostic(
            event = "session_started",
            details = mapOf(
                "resumePositionMs" to initialTarget,
                "hasSegmentSession" to media.sessionId.isNotBlank(),
                "hasAudioCompatibility" to !media.audioTranscodeUrl.isNullOrBlank(),
                "subtitleTrackCount" to media.subtitleTracks.size,
                "audioTrackCount" to media.audioTracks.size
            )
        )
        if (media.sessionId.isNotBlank()) {
            prepareSegmentAt(initialTarget, "startup")
        } else {
            startProgressiveFallback(initialTarget, true)
        }
    }

    LaunchedEffect(media.audioTracks) {
        if (media.audioTracks.isNotEmpty() && selectedAudioStreamIndex == null) {
            selectedAudioStreamIndex = (
                media.audioTracks.firstOrNull { it.isDefault } ?: media.audioTracks.first()
            ).streamIndex
        }
        refreshTracks()
    }

    // Subtitle discovery finishes after playback starts. Attach the newly
    // discovered tracks without losing the current source timestamp.
    LaunchedEffect(media.subtitleTracks) {
        if (media.subtitleTracks.isEmpty() || player.mediaItemCount == 0) return@LaunchedEffect
        val shouldPlay = userWantsPlay && player.playWhenReady
        val currentTimelinePosition = (
            if (usingAudioCompatibility) timelineOffsetMs + player.currentPosition.coerceAtLeast(0L)
            else player.currentPosition.coerceAtLeast(0L)
        ).let { boundTimelinePosition(it, durationMs) }
        if (usingAudioCompatibility && !usingSegmentPlayback) timelineOffsetMs = currentTimelinePosition
        val segmentLocalPosition = player.currentPosition.coerceAtLeast(0L)
        player.setMediaItem(
            buildExoMediaItem(
                media = media,
                startOffsetMs = when {
                    usingSegmentPlayback -> timelineOffsetMs
                    usingAudioCompatibility -> currentTimelinePosition
                    else -> 0L
                },
                streamUrlOverride = when {
                    usingSegmentPlayback -> segmentPlaylistUrl
                    usingAudioCompatibility -> media.audioTranscodeUrl ?: media.streamUrl
                    else -> media.streamUrl
                },
                isTranscodedAudioOverride = usingAudioCompatibility && !usingSegmentPlayback,
                audioStreamIndex = if (usingSegmentPlayback) null else selectedAudioStreamIndex,
                isSegmentPlaylist = usingSegmentPlayback
            ),
            when {
                usingSegmentPlayback -> segmentLocalPosition
                usingAudioCompatibility -> 0L
                else -> currentTimelinePosition
            }
        )
        player.prepare()
        player.playWhenReady = shouldPlay
    }

    LaunchedEffect(player, media.streamUrl) {
        while (isActive) {
            delay(350L)
            val localPosition = player.currentPosition.coerceAtLeast(0L)
            val current = absoluteTimelinePosition(
                path = playbackPath(),
                timelineOffsetMs = timelineOffsetMs,
                playerPositionMs = localPosition,
                durationMs = durationMs
            )
            val actualDuration = player.duration.takeIf { it > 0L } ?: 0L
            val timelineDuration = when {
                usingSegmentPlayback -> latestMedia.durationMs.takeIf { it > 0L }
                    ?: (timelineOffsetMs + actualDuration)
                usingAudioCompatibility -> timelineOffsetMs + actualDuration
                else -> actualDuration
            }
            durationMs = max(durationMs, timelineDuration)
            if (!isScrubbing) {
                positionMs = current
                scrubPositionMs = current
                if (!isBuffering) seekAnchorMs.set(current)
            }
            val nowElapsedMs = SystemClock.elapsedRealtime()
            if (nowElapsedMs - lastProgressReportElapsedMs >= EXO_PROGRESS_REPORT_INTERVAL_MS) {
                lastProgressReportElapsedMs = nowElapsedMs
                onProgress(current, durationMs)
            }
        }
    }

    LaunchedEffect(controlsNonce, controlsVisible, activePanel, isPlaying) {
        if (!controlsVisible || activePanel != VlcPanelType.None || !isPlaying) return@LaunchedEffect
        delay(EXO_CONTROL_HIDE_MS)
        controlsVisible = false
    }

    BackHandler {
        if (activePanel != VlcPanelType.None) {
            activePanel = VlcPanelType.None
            revealControls()
        } else {
            onBack()
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .testTag(PlayerTestTags.Root)
            .background(Color.Black)
            .clickable(
                indication = null,
                interactionSource = remember { MutableInteractionSource() }
            ) {
                controlsVisible = !controlsVisible
                if (!controlsVisible) activePanel = VlcPanelType.None
                controlsNonce += 1
            }
    ) {
        AndroidView(
            factory = { ctx ->
                PlayerView(ctx).apply {
                    useController = false
                    this.player = player
                    resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
                    setShutterBackgroundColor(android.graphics.Color.BLACK)
                }
            },
            update = { view ->
                view.player = player
                view.resizeMode = when (aspectModeIndex) {
                    1 -> AspectRatioFrameLayout.RESIZE_MODE_FILL
                    2 -> AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                    3 -> AspectRatioFrameLayout.RESIZE_MODE_FIXED_WIDTH
                    else -> AspectRatioFrameLayout.RESIZE_MODE_FIT
                }
            },
            modifier = Modifier.fillMaxSize()
        )

        if (isBuffering) {
            Box(
                Modifier.fillMaxSize().testTag(PlayerTestTags.Buffering).background(Color.Black.copy(alpha = 0.38f)),
                contentAlignment = Alignment.Center
            ) {
                CircularProgressIndicator(color = ExoAccent, strokeWidth = 3.dp)
            }
        }

        AnimatedVisibility(visible = controlsVisible, enter = fadeIn(), exit = fadeOut()) {
            VlcControls(
                media = media,
                isPlaying = isPlaying,
                positionMs = if (isScrubbing) scrubPositionMs else positionMs,
                durationMs = durationMs,
                onBack = onBack,
                onTogglePlay = {
                    if (player.isPlaying || player.playWhenReady) {
                        userWantsPlay = false
                        pausedByLifecycle = false
                        player.pause()
                    } else {
                        userWantsPlay = true
                        player.play()
                    }
                    revealControls()
                },
                // Use Media3's live position, not the UI counter that refreshes
                // every 350 ms. This also makes rapid repeated taps accumulate.
                onSeekBack = { seekTo(seekAnchorMs.get() - EXO_SEEK_STEP_MS) },
                onSeekForward = { seekTo(seekAnchorMs.get() + EXO_SEEK_STEP_MS) },
                onScrub = {
                    isScrubbing = true
                    scrubPositionMs = it
                },
                onScrubFinished = {
                    val target = scrubPositionMs
                    isScrubbing = false
                    seekTo(target)
                },
                speed = playbackSpeed,
                onOpenTracks = { activePanel = VlcPanelType.Tracks },
                onOpenSpeed = { activePanel = VlcPanelType.Speed },
                onOpenDisplay = { activePanel = VlcPanelType.Display },
                onOpenInfo = { activePanel = VlcPanelType.Info },
                engineLabel = when {
                    usingSegmentPlayback -> "Media3 • CMAF hızlı seek"
                    usingAudioCompatibility -> "Media3 • AAC uyumlu akış"
                    else -> "Media3 • Doğrudan MKV"
                }
            )
        }

        if (activePanel != VlcPanelType.None) {
            Box(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = 0.45f))
                    .clickable(
                        indication = null,
                        interactionSource = remember { MutableInteractionSource() }
                    ) { activePanel = VlcPanelType.None },
                contentAlignment = Alignment.BottomCenter
            ) {
                VlcBottomPanel(
                    panel = activePanel,
                    audioTracks = audioTracks,
                    subtitleTracks = subtitleTracks,
                    speed = playbackSpeed,
                    aspectModeIndex = aspectModeIndex,
                    media = media.copy(subtitleTracks = emptyList(), aiVttUrl = null),
                    onClose = { activePanel = VlcPanelType.None },
                    onAudioSelected = { option ->
                        if (usingSegmentPlayback) {
                            selectSegmentAudio(option.id)
                        } else if (media.audioTracks.isNotEmpty() && !media.audioTranscodeUrl.isNullOrBlank()) {
                            if (option.id != selectedAudioStreamIndex || !usingAudioCompatibility) {
                                switchToCompatibleAudio(option.id)
                            }
                        } else {
                            selectedAudioStreamIndex = option.id
                            val media3Ordinal = media3AudioOrdinal(
                                media.audioTracks.map { it.streamIndex },
                                option.id
                            )
                                ?: option.id
                            selectTrack(C.TRACK_TYPE_AUDIO, media3Ordinal)
                        }
                    },
                    onSubtitleSelected = { selectTrack(C.TRACK_TYPE_TEXT, it.id) },
                    onExternalSubtitleSelected = {},
                    allowSubtitleImport = true,
                    subtitleImporting = subtitleImporting,
                    onImportSubtitle = {
                        subtitlePicker.launch(
                            arrayOf(
                                "application/x-subrip",
                                "text/vtt",
                                "text/plain",
                                "application/octet-stream"
                            )
                        )
                    },
                    onSpeedSelected = {
                        playbackSpeed = it
                        player.setPlaybackSpeed(it)
                    },
                    onAspectSelected = { aspectModeIndex = it },
                    engineLabel = when {
                        usingSegmentPlayback -> "AndroidX Media3 • 2 sn CMAF segmentleri"
                        usingAudioCompatibility -> "AndroidX Media3 • zaman konumlu AAC akışı"
                        else -> "AndroidX Media3 • HTTP Range doğrudan oynatma"
                    }
                )
            }
        }

        errorMessage?.let { message ->
            Box(
                Modifier.fillMaxSize().testTag(PlayerTestTags.Error).background(Color.Black.copy(alpha = 0.72f)),
                contentAlignment = Alignment.Center
            ) {
                androidx.compose.foundation.layout.Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(message, color = Color(0xFFFF8A9A), fontSize = 16.sp, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.height(14.dp))
                    Button(
                        onClick = {
                            errorMessage = null
                            userWantsPlay = true
                            player.prepare()
                            player.play()
                        },
                        modifier = Modifier.testTag(PlayerTestTags.Retry),
                        colors = ButtonDefaults.buttonColors(containerColor = ExoAccent),
                        shape = RoundedCornerShape(18.dp)
                    ) { Text("Tekrar dene") }
                }
            }
        }
    }
}

private fun PlaybackException.httpStatusCode(): Int? {
    var current: Throwable? = this
    repeat(12) {
        if (current is HttpDataSource.InvalidResponseCodeException) {
            return (current as HttpDataSource.InvalidResponseCodeException).responseCode
        }
        current = current?.cause
    }
    return null
}

private tailrec fun Context.findExoActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findExoActivity()
    else -> null
}

private fun buildExoMediaItem(
    media: PlaybackMedia,
    startOffsetMs: Long,
    streamUrlOverride: String = media.streamUrl,
    isTranscodedAudioOverride: Boolean = media.isTranscodedAudio,
    audioStreamIndex: Int? = null,
    isSegmentPlaylist: Boolean = false
): MediaItem {
    val shiftedStartMs = if (isTranscodedAudioOverride || isSegmentPlaylist) {
        startOffsetMs.coerceAtLeast(0L)
    } else {
        0L
    }
    val firstTurkishIndex = media.subtitleTracks.indexOfFirst { it.language.equals("tr", ignoreCase = true) }
    val subtitleConfigurations = media.subtitleTracks.mapIndexed { index, track ->
        val subtitleUrl = if (shiftedStartMs > 0L) {
            appendExoQuery(track.url, "start", "%.3f".format(java.util.Locale.US, shiftedStartMs / 1_000.0))
        } else {
            track.url
        }
        MediaItem.SubtitleConfiguration.Builder(Uri.parse(subtitleUrl)).apply {
            setMimeType(MimeTypes.TEXT_VTT)
            track.language.takeIf { it.isNotBlank() }?.let { setLanguage(it) }
            setLabel(track.label)
            setSelectionFlags(if (index == firstTurkishIndex) C.SELECTION_FLAG_DEFAULT else 0)
        }.build()
    }
    var streamUrl = streamUrlOverride
    if (isTranscodedAudioOverride && !isSegmentPlaylist && shiftedStartMs > 0L) {
        streamUrl = appendExoQuery(streamUrl, "start", "%.3f".format(java.util.Locale.US, shiftedStartMs / 1_000.0))
    }
    if (isTranscodedAudioOverride && audioStreamIndex != null) {
        streamUrl = appendExoQuery(streamUrl, "audioStreamIndex", audioStreamIndex.toString())
    }
    return MediaItem.Builder()
        .setUri(streamUrl)
        .apply {
            when {
                isSegmentPlaylist -> setMimeType(MimeTypes.APPLICATION_M3U8)
                isTranscodedAudioOverride -> setMimeType(MimeTypes.VIDEO_MP4)
            }
        }
        .setSubtitleConfigurations(subtitleConfigurations)
        .build()
}

private fun appendExoQuery(url: String, name: String, value: String): String {
    val separator = if (url.contains('?')) '&' else '?'
    return "$url$separator${Uri.encode(name)}=${Uri.encode(value)}"
}

private data class ImportedSubtitleDocument(
    val originalName: String,
    val fileName: String,
    val content: String
)

private fun readSubtitleDocument(context: Context, uri: Uri): ImportedSubtitleDocument {
    val displayName = context.contentResolver.query(
        uri,
        arrayOf(OpenableColumns.DISPLAY_NAME),
        null,
        null,
        null
    )?.use { cursor: Cursor ->
        if (!cursor.moveToFirst()) null
        else cursor.getString(cursor.getColumnIndexOrThrow(OpenableColumns.DISPLAY_NAME))
    }?.takeIf { it.isNotBlank() } ?: "altyazi.srt"

    val extension = displayName.substringAfterLast('.', "").lowercase()
    if (extension !in setOf("srt", "vtt", "webvtt", "ass", "ssa")) {
        throw IllegalArgumentException("SRT, VTT veya ASS altyazı dosyası seç.")
    }
    val bytes = context.contentResolver.openInputStream(uri)?.use { input ->
        val output = ByteArrayOutputStream()
        val buffer = ByteArray(16 * 1024)
        var total = 0
        while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            total += count
            if (total > 6 * 1024 * 1024) {
                throw IllegalArgumentException("Altyazı dosyası 6 MB sınırını aşıyor.")
            }
            output.write(buffer, 0, count)
        }
        output.toByteArray()
    } ?: throw IllegalArgumentException("Altyazı dosyası okunamadı.")

    val decoded = decodeSubtitleText(bytes).replace("\r\n", "\n").replace('\r', '\n')
    val normalized = if (extension == "ass" || extension == "ssa" || decoded.contains("[Events]", true)) {
        convertAssToSrt(decoded)
    } else {
        decoded
    }
    if (!normalized.contains("-->")) {
        throw IllegalArgumentException("Dosyada geçerli altyazı zamanları bulunamadı.")
    }
    val uploadName = if (extension == "ass" || extension == "ssa") {
        displayName.substringBeforeLast('.') + ".srt"
    } else {
        displayName
    }
    return ImportedSubtitleDocument(displayName, uploadName, normalized)
}

private fun decodeSubtitleText(bytes: ByteArray): String {
    if (bytes.size >= 2 && bytes[0] == 0xFF.toByte() && bytes[1] == 0xFE.toByte()) {
        return bytes.copyOfRange(2, bytes.size).toString(Charsets.UTF_16LE)
    }
    if (bytes.size >= 2 && bytes[0] == 0xFE.toByte() && bytes[1] == 0xFF.toByte()) {
        return bytes.copyOfRange(2, bytes.size).toString(Charsets.UTF_16BE)
    }
    val payload = if (
        bytes.size >= 3 && bytes[0] == 0xEF.toByte() && bytes[1] == 0xBB.toByte() && bytes[2] == 0xBF.toByte()
    ) bytes.copyOfRange(3, bytes.size) else bytes
    val utf8 = runCatching {
        Charsets.UTF_8.newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
            .decode(ByteBuffer.wrap(payload))
            .toString()
    }.getOrNull()
    return utf8 ?: payload.toString(Charset.forName("windows-1254"))
}

private fun convertAssToSrt(content: String): String {
    var inEvents = false
    var fields = listOf("Layer", "Start", "End", "Style", "Name", "MarginL", "MarginR", "MarginV", "Effect", "Text")
    val cues = mutableListOf<Triple<String, String, String>>()
    content.lineSequence().forEach { rawLine ->
        val line = rawLine.trim()
        if (line.startsWith('[')) {
            inEvents = line.equals("[Events]", ignoreCase = true)
            return@forEach
        }
        if (!inEvents) return@forEach
        if (line.startsWith("Format:", ignoreCase = true)) {
            fields = line.substringAfter(':').split(',').map { it.trim() }
            return@forEach
        }
        if (!line.startsWith("Dialogue:", ignoreCase = true)) return@forEach
        val values = line.substringAfter(':').trimStart().split(',', limit = fields.size)
        val startIndex = fields.indexOfFirst { it.equals("Start", true) }
        val endIndex = fields.indexOfFirst { it.equals("End", true) }
        val textIndex = fields.indexOfFirst { it.equals("Text", true) }
        if (startIndex !in values.indices || endIndex !in values.indices || textIndex !in values.indices) return@forEach
        val start = assTimeToSrt(values[startIndex]) ?: return@forEach
        val end = assTimeToSrt(values[endIndex]) ?: return@forEach
        val text = values[textIndex]
            .replace(Regex("\\{[^}]*}"), "")
            .replace("\\N", "\n")
            .replace("\\n", "\n")
            .replace("\\h", " ")
            .trim()
        if (text.isNotBlank()) cues += Triple(start, end, text)
    }
    if (cues.isEmpty()) throw IllegalArgumentException("ASS dosyasında geçerli diyalog bulunamadı.")
    return buildString {
        cues.forEachIndexed { index, cue ->
            append(index + 1).append('\n')
            append(cue.first).append(" --> ").append(cue.second).append('\n')
            append(cue.third).append("\n\n")
        }
    }
}

private fun assTimeToSrt(value: String): String? {
    val match = Regex("(\\d+):(\\d{1,2}):(\\d{1,2})[.](\\d{1,3})").matchEntire(value.trim()) ?: return null
    val hours = match.groupValues[1].toIntOrNull() ?: return null
    val minutes = match.groupValues[2].toIntOrNull() ?: return null
    val seconds = match.groupValues[3].toIntOrNull() ?: return null
    val fraction = match.groupValues[4].padEnd(3, '0').take(3).toIntOrNull() ?: return null
    return "%02d:%02d:%02d,%03d".format(hours, minutes, seconds, fraction)
}

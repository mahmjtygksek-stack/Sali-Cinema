package com.salicinema.app.ui.screens

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.pm.ActivityInfo
import android.net.Uri
import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.AspectRatio
import androidx.compose.material.icons.rounded.Audiotrack
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Forward10
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.MoreHoriz
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Replay10
import androidx.compose.material.icons.rounded.Speed
import androidx.compose.material.icons.rounded.Subtitles
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.salicinema.app.data.PlaybackMedia
import com.salicinema.app.data.PlaybackSubtitleTrack
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import org.videolan.libvlc.LibVLC
import org.videolan.libvlc.Media
import org.videolan.libvlc.MediaPlayer
import org.videolan.libvlc.util.VLCVideoLayout
import kotlin.math.abs
import kotlin.math.max

private const val SEEK_STEP_MS = 10_000L
private const val CONTROL_HIDE_DELAY_MS = 4_500L
private val VlcPurple = Color(0xFFE50914)
private val VlcPurpleBright = Color(0xFFFFFFFF)
private val VlcPanel = Color(0xFF202020)
private val VlcMuted = Color(0xFFB3B3B3)

object PlayerTestTags {
    const val Root = "player-root"
    const val Buffering = "player-buffering"
    const val Error = "player-error"
    const val Retry = "player-retry"
    const val SeekBack = "player-seek-back"
    const val TogglePlay = "player-toggle-play"
    const val SeekForward = "player-seek-forward"
    const val Timeline = "player-timeline"
    const val Position = "player-position"
    const val Tracks = "player-tracks"
}

enum class VlcPanelType { None, Tracks, Speed, Display, Info }

data class VlcTrackOption(
    val id: Int,
    val label: String,
    val selected: Boolean
)

private data class PendingSeek(
    val requestId: Int,
    val targetMs: Long,
    val subtitleTrackId: Int,
    val resumeAfterSeek: Boolean
)

@Composable
fun LegacyVlcPlayerScreen(
    media: PlaybackMedia?,
    onProgress: (positionMs: Long, durationMs: Long) -> Unit,
    onSeekRequested: (targetMs: Long) -> Unit,
    onBack: () -> Unit
) {
    if (media == null) {
        Box(Modifier.fillMaxSize().background(Color.Black), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(color = VlcPurple)
        }
        return
    }

    val context = LocalContext.current
    val activity = remember(context) { context.findActivity() }
    val initialPosition = remember(media.streamUrl, media.resumePositionMs) {
        media.resumePositionMs.coerceAtLeast(0L)
    }

    var controlsVisible by remember(media.streamUrl) { mutableStateOf(true) }
    var controlsNonce by remember(media.streamUrl) { mutableIntStateOf(0) }
    var activePanel by remember(media.streamUrl) { mutableStateOf(VlcPanelType.None) }
    var isPlaying by remember(media.streamUrl) { mutableStateOf(false) }
    var isBuffering by remember(media.streamUrl) { mutableStateOf(true) }
    var hasVideoOutput by remember(media.streamUrl) { mutableStateOf(false) }
    var errorMessage by remember(media.streamUrl) { mutableStateOf<String?>(null) }
    var positionMs by remember(media.streamUrl) { mutableLongStateOf(initialPosition) }
    var durationMs by remember(media.streamUrl) {
        mutableLongStateOf(media.durationMs.coerceAtLeast(0L))
    }
    var scrubPositionMs by remember(media.streamUrl) { mutableLongStateOf(initialPosition) }
    var isScrubbing by remember(media.streamUrl) { mutableStateOf(false) }
    var playbackSpeed by remember(media.streamUrl) { mutableStateOf(1f) }
    var aspectModeIndex by remember(media.streamUrl) { mutableIntStateOf(0) }
    var audioTracks by remember(media.streamUrl) { mutableStateOf(emptyList<VlcTrackOption>()) }
    var subtitleTracks by remember(media.streamUrl) { mutableStateOf(emptyList<VlcTrackOption>()) }
    var trackRefreshNonce by remember(media.streamUrl) { mutableIntStateOf(0) }
    var attached by remember(media.streamUrl) { mutableStateOf(false) }
    var initialSubtitleApplied by remember(media.streamUrl) { mutableStateOf(false) }
    var lastEnabledSubtitleTrackId by remember(media.streamUrl) { mutableIntStateOf(-1) }
    var seekRequestId by remember(media.streamUrl) { mutableIntStateOf(0) }
    var pendingSubtitleSeek by remember(media.streamUrl) {
        mutableStateOf<PendingSeek?>(null)
    }

    val libVlc = remember(media.streamUrl) {
        LibVLC(
            context.applicationContext,
            arrayListOf(
                "--no-video-title-show",
                "--network-caching=1500",
                "--file-caching=1000",
                "--live-caching=1000",
                "--avcodec-hw=any",
                "--http-reconnect",
                "--audio-time-stretch",
                "--sub-language=tur,tr,eng,en",
                "--audio-language=tur,tr,eng,en"
            )
        )
    }

    val vlcPlayer = remember(media.streamUrl, libVlc) {
        MediaPlayer(libVlc)
    }

    fun revealControls() {
        controlsVisible = true
        controlsNonce += 1
    }

    fun openMediaAt(targetMs: Long) {
        runCatching { vlcPlayer.stop() }
        hasVideoOutput = false
        isBuffering = true
        errorMessage = null
        initialSubtitleApplied = false
        val startSeconds = targetMs.coerceAtLeast(0L) / 1_000.0
        val vlcMedia = Media(libVlc, Uri.parse(media.streamUrl)).apply {
            setHWDecoderEnabled(true, true)
            addOption(":codec=mediacodec_ndk,mediacodec_jni,all")
            addOption(":network-caching=1500")
            addOption(":file-caching=1000")
            addOption(":http-reconnect")
            addOption(":input-fast-seek")
            addOption(":no-video-title-show")
            addOption(":audio-time-stretch")
            if (startSeconds > 0.05) addOption(":start-time=${"%.3f".format(java.util.Locale.US, startSeconds)}")
        }
        vlcPlayer.media = vlcMedia
        vlcMedia.release()
        vlcPlayer.play()
    }

    fun seekTo(target: Long) {
        val bounded = if (durationMs > 0L) target.coerceIn(0L, durationMs) else target.coerceAtLeast(0L)
        onSeekRequested(bounded)
        val currentSubtitleTrack = runCatching { vlcPlayer.spuTrack }.getOrDefault(-1)
        if (currentSubtitleTrack >= 0) lastEnabledSubtitleTrackId = currentSubtitleTrack
        val subtitleTrackToRestore = currentSubtitleTrack
            .takeIf { it >= 0 }
            ?: lastEnabledSubtitleTrackId.takeIf { it >= 0 }

        val resumeAfterSeek = runCatching { vlcPlayer.isPlaying }.getOrDefault(isPlaying)
        if (subtitleTrackToRestore != null) {
            runCatching { vlcPlayer.spuTrack = -1 }
            runCatching { vlcPlayer.setSpuDelay(0L) }
        }
        seekRequestId += 1
        pendingSubtitleSeek = PendingSeek(
            requestId = seekRequestId,
            targetMs = bounded,
            subtitleTrackId = subtitleTrackToRestore ?: -1,
            resumeAfterSeek = resumeAfterSeek
        )
        isBuffering = resumeAfterSeek
        positionMs = bounded
        scrubPositionMs = bounded
        openMediaAt(bounded)
        revealControls()
    }

    fun refreshTracks() {
        val currentAudio = runCatching { vlcPlayer.audioTrack }.getOrDefault(-1)
        val currentSpu = runCatching { vlcPlayer.spuTrack }.getOrDefault(-1)
        if (currentSpu >= 0) {
            lastEnabledSubtitleTrackId = currentSpu
        } else if (pendingSubtitleSeek == null) {
            lastEnabledSubtitleTrackId = -1
        }
        audioTracks = runCatching {
            vlcPlayer.audioTracks?.map {
                VlcTrackOption(
                    id = it.id,
                    label = cleanTrackLabel(it.name, "Ses"),
                    selected = it.id == currentAudio
                )
            }.orEmpty()
        }.getOrDefault(emptyList())
        subtitleTracks = runCatching {
            vlcPlayer.spuTracks?.map {
                VlcTrackOption(
                    id = it.id,
                    label = if (it.id == -1) "Kapalı" else cleanTrackLabel(it.name, "Altyazı"),
                    selected = it.id == currentSpu
                )
            }.orEmpty()
        }.getOrDefault(emptyList())
    }

    DisposableEffect(activity) {
        val previousOrientation = activity?.requestedOrientation
        activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        activity?.window?.let { window ->
            WindowCompat.setDecorFitsSystemWindows(window, false)
            WindowInsetsControllerCompat(window, window.decorView).apply {
                hide(WindowInsetsCompat.Type.systemBars())
                systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        }
        onDispose {
            activity?.requestedOrientation = previousOrientation ?: ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            activity?.window?.let { window ->
                WindowCompat.setDecorFitsSystemWindows(window, true)
                WindowInsetsControllerCompat(window, window.decorView)
                    .show(WindowInsetsCompat.Type.systemBars())
            }
        }
    }

    DisposableEffect(vlcPlayer) {
        vlcPlayer.setEventListener { event ->
            when (event.type) {
                MediaPlayer.Event.Opening -> {
                    isBuffering = true
                    errorMessage = null
                }
                MediaPlayer.Event.Buffering -> isBuffering = event.buffering < 99.5f
                MediaPlayer.Event.Playing -> {
                    isPlaying = true
                    isBuffering = false
                    durationMs = max(durationMs, vlcPlayer.length.coerceAtLeast(0L))
                    trackRefreshNonce += 1
                }
                MediaPlayer.Event.Paused -> isPlaying = false
                MediaPlayer.Event.Stopped, MediaPlayer.Event.EndReached -> {
                    isPlaying = false
                    isBuffering = false
                }
                MediaPlayer.Event.TimeChanged -> {
                    val value = vlcPlayer.time.coerceAtLeast(0L)
                    val pendingTarget = pendingSubtitleSeek?.targetMs
                    if (pendingTarget == null || abs(value - pendingTarget) <= 1_500L) {
                        positionMs = value
                        if (!isScrubbing) scrubPositionMs = value
                    }
                }
                MediaPlayer.Event.LengthChanged -> {
                    durationMs = max(durationMs, vlcPlayer.length.coerceAtLeast(0L))
                }
                MediaPlayer.Event.Vout -> {
                    hasVideoOutput = true
                    isBuffering = false
                }
                MediaPlayer.Event.EncounteredError -> {
                    isPlaying = false
                    isBuffering = false
                    errorMessage = "Video kaynağı açılamadı. Kaynağı yeniden dene."
                }
            }
        }
        onDispose {
            runCatching { onProgress(positionMs, durationMs) }
            runCatching { vlcPlayer.stop() }
            runCatching { vlcPlayer.detachViews() }
            runCatching { vlcPlayer.release() }
            runCatching { libVlc.release() }
        }
    }

    LaunchedEffect(attached, media.streamUrl) {
        if (!attached) return@LaunchedEffect
        openMediaAt(initialPosition)
    }

    LaunchedEffect(attached, hasVideoOutput, media.streamUrl) {
        if (!attached || hasVideoOutput) return@LaunchedEffect
        delay(10_000)
        if (!hasVideoOutput) {
            isBuffering = false
            errorMessage = "Video 10 saniyede başlatılamadı. Kaynağı yeniden dene."
        }
    }

    LaunchedEffect(trackRefreshNonce) {
        if (trackRefreshNonce == 0) return@LaunchedEffect
        delay(650)
        refreshTracks()
        if (!initialSubtitleApplied) {
            val preferred = media.subtitleTracks.firstOrNull {
                it.language.equals("tr", ignoreCase = true)
            } ?: media.subtitleTracks.firstOrNull()
            var subtitleAdded = false
            if (preferred != null) {
                runCatching {
                    vlcPlayer.addSlave(0, Uri.parse(preferred.url), true)
                }.onSuccess { subtitleAdded = true }
            } else if (!media.aiVttUrl.isNullOrBlank()) {
                runCatching {
                    vlcPlayer.addSlave(0, Uri.parse(media.aiVttUrl!!), true)
                }.onSuccess { subtitleAdded = true }
            }
            if (subtitleAdded) {
                initialSubtitleApplied = true
                delay(350)
                refreshTracks()
            }
        }
    }

    // Subtitle discovery runs after video startup. Attach the result without restarting playback.
    LaunchedEffect(media.subtitleTracks, media.aiVttUrl, hasVideoOutput) {
        if (!hasVideoOutput || initialSubtitleApplied) return@LaunchedEffect
        val preferred = media.subtitleTracks.firstOrNull {
            it.language.equals("tr", ignoreCase = true)
        } ?: media.subtitleTracks.firstOrNull()
        val subtitleUrl = preferred?.url ?: media.aiVttUrl
        if (!subtitleUrl.isNullOrBlank()) {
            runCatching { vlcPlayer.addSlave(0, Uri.parse(subtitleUrl), true) }
                .onSuccess {
                    initialSubtitleApplied = true
                    delay(350)
                    refreshTracks()
                }
        }
    }

    LaunchedEffect(pendingSubtitleSeek?.requestId) {
        val request = pendingSubtitleSeek ?: return@LaunchedEffect
        val deadline = SystemClock.elapsedRealtime() + 6_000L

        while (SystemClock.elapsedRealtime() < deadline) {
            val currentTime = runCatching { vlcPlayer.time }
                .getOrDefault(request.targetMs)
                .coerceAtLeast(0L)
            if (abs(currentTime - request.targetMs) <= 1_500L) {
                // Give LibVLC one render turn to discard subtitle cues from the old timestamp.
                delay(90L)
                break
            }
            delay(250L)
        }

        if (pendingSubtitleSeek?.requestId != request.requestId) return@LaunchedEffect
        runCatching { vlcPlayer.setSpuDelay(0L) }
        if (request.subtitleTrackId >= 0) {
            runCatching { vlcPlayer.spuTrack = request.subtitleTrackId }
            lastEnabledSubtitleTrackId = request.subtitleTrackId
        }
        pendingSubtitleSeek = null
        trackRefreshNonce += 1

        if (request.resumeAfterSeek && !vlcPlayer.isPlaying) {
            vlcPlayer.play()
        } else if (!request.resumeAfterSeek) {
            if (vlcPlayer.isPlaying) vlcPlayer.pause()
            isBuffering = false
        }
    }

    LaunchedEffect(controlsNonce, controlsVisible, activePanel, isPlaying) {
        if (!controlsVisible || activePanel != VlcPanelType.None || !isPlaying) return@LaunchedEffect
        delay(CONTROL_HIDE_DELAY_MS)
        controlsVisible = false
    }

    LaunchedEffect(vlcPlayer, media.streamUrl) {
        while (isActive) {
            delay(1_000)
            val current = runCatching { vlcPlayer.time }.getOrDefault(positionMs).coerceAtLeast(0L)
            val length = runCatching { vlcPlayer.length }.getOrDefault(durationMs).coerceAtLeast(0L)
            durationMs = max(durationMs, length)
            val pendingTarget = pendingSubtitleSeek?.targetMs
            if (pendingTarget == null || abs(current - pendingTarget) <= 1_500L) {
                positionMs = current
                if (!isScrubbing) scrubPositionMs = current
            }
            onProgress(current, durationMs)
        }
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
            modifier = Modifier.fillMaxSize(),
            factory = { ctx ->
                VLCVideoLayout(ctx).also { layout ->
                    // SurfaceView preserves MediaCodec's HDR/color metadata. TextureView can
                    // flatten HDR into a washed-out SDR image on Android 13+ devices.
                    vlcPlayer.attachViews(layout, null, true, false)
                    attached = true
                }
            },
            update = {
                runCatching { vlcPlayer.updateVideoSurfaces() }
            }
        )

        if (isBuffering && errorMessage == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    CircularProgressIndicator(color = VlcPurple, strokeWidth = 3.dp)
                    Spacer(Modifier.height(14.dp))
                    Text("Video hazırlanıyor", color = Color.White, fontWeight = FontWeight.Bold)
                    Text(
                        if (hasVideoOutput) "Akış dengeleniyor" else "Donanım hızlandırmalı görüntü başlatılıyor",
                        color = VlcMuted,
                        fontSize = 13.sp
                    )
                }
            }
        }

        errorMessage?.let { message ->
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(message, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                    Spacer(Modifier.height(14.dp))
                    Button(
                        onClick = {
                            errorMessage = null
                            isBuffering = true
                            vlcPlayer.stop()
                            vlcPlayer.play()
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = VlcPurple)
                    ) {
                        Icon(Icons.Rounded.Refresh, contentDescription = null)
                        Spacer(Modifier.width(8.dp))
                        Text("Tekrar dene")
                    }
                }
            }
        }

        AnimatedVisibility(
            visible = controlsVisible,
            enter = fadeIn(),
            exit = fadeOut()
        ) {
            VlcControls(
                media = media,
                isPlaying = isPlaying,
                positionMs = if (isScrubbing) scrubPositionMs else positionMs,
                durationMs = durationMs,
                onBack = onBack,
                onTogglePlay = {
                    if (vlcPlayer.isPlaying) vlcPlayer.pause() else vlcPlayer.play()
                    revealControls()
                },
                onSeekBack = { seekTo(positionMs - SEEK_STEP_MS) },
                onSeekForward = { seekTo(positionMs + SEEK_STEP_MS) },
                onScrub = {
                    isScrubbing = true
                    scrubPositionMs = it
                },
                onScrubFinished = {
                    isScrubbing = false
                    seekTo(scrubPositionMs)
                },
                speed = playbackSpeed,
                onOpenTracks = { activePanel = VlcPanelType.Tracks },
                onOpenSpeed = { activePanel = VlcPanelType.Speed },
                onOpenDisplay = { activePanel = VlcPanelType.Display },
                onOpenInfo = { activePanel = VlcPanelType.Info }
            )
        }

        if (activePanel != VlcPanelType.None) {
            Box(
                Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = 0.42f))
                    .clickable(
                        indication = null,
                        interactionSource = remember { MutableInteractionSource() }
                    ) { activePanel = VlcPanelType.None }
            )
            Box(
                modifier = Modifier.fillMaxSize(),
                contentAlignment = Alignment.BottomCenter
            ) {
                VlcBottomPanel(
                panel = activePanel,
                audioTracks = audioTracks,
                subtitleTracks = subtitleTracks,
                speed = playbackSpeed,
                aspectModeIndex = aspectModeIndex,
                media = media,
                onClose = { activePanel = VlcPanelType.None },
                onAudioSelected = { option ->
                    runCatching { vlcPlayer.audioTrack = option.id }
                    refreshTracks()
                    activePanel = VlcPanelType.None
                    revealControls()
                },
                onSubtitleSelected = { option ->
                    runCatching { vlcPlayer.spuTrack = option.id }
                    runCatching { vlcPlayer.setSpuDelay(0L) }
                    lastEnabledSubtitleTrackId = option.id
                    refreshTracks()
                    activePanel = VlcPanelType.None
                    revealControls()
                },
                onExternalSubtitleSelected = { track ->
                    runCatching {
                        vlcPlayer.addSlave(0, Uri.parse(track.url), true)
                        vlcPlayer.setSpuDelay(0L)
                    }
                    trackRefreshNonce += 1
                    activePanel = VlcPanelType.None
                    revealControls()
                },
                onSpeedSelected = { speed ->
                    playbackSpeed = speed
                    vlcPlayer.rate = speed
                    activePanel = VlcPanelType.None
                    revealControls()
                },
                onAspectSelected = { index ->
                    aspectModeIndex = index
                    when (index) {
                        0 -> {
                            vlcPlayer.scale = 0f
                            vlcPlayer.aspectRatio = null
                        }
                        1 -> vlcPlayer.aspectRatio = "16:9"
                        2 -> vlcPlayer.aspectRatio = "4:3"
                        3 -> {
                            vlcPlayer.aspectRatio = null
                            vlcPlayer.scale = 1f
                        }
                    }
                    activePanel = VlcPanelType.None
                    revealControls()
                }
                )
            }
        }
    }
}

@Composable
fun VlcControls(
    media: PlaybackMedia,
    isPlaying: Boolean,
    positionMs: Long,
    durationMs: Long,
    onBack: () -> Unit,
    onTogglePlay: () -> Unit,
    onSeekBack: () -> Unit,
    onSeekForward: () -> Unit,
    onScrub: (Long) -> Unit,
    onScrubFinished: () -> Unit,
    speed: Float,
    onOpenTracks: () -> Unit,
    onOpenSpeed: () -> Unit,
    onOpenDisplay: () -> Unit,
    onOpenInfo: () -> Unit,
    engineLabel: String = "LibVLC"
) {
    Box(
        Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    listOf(
                        Color.Black.copy(alpha = 0.78f),
                        Color.Transparent,
                        Color.Black.copy(alpha = 0.88f)
                    )
                )
            )
    ) {
        Row(
            modifier = Modifier
                .align(Alignment.TopStart)
                .fillMaxWidth()
                .padding(horizontal = 28.dp, vertical = 18.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Geri", tint = Color.White)
            }
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    playerTitle(media),
                    color = Color.White,
                    fontSize = 22.sp,
                    fontWeight = FontWeight.ExtraBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    listOfNotNull(media.year?.toString(), engineLabel).joinToString(" • "),
                    color = Color.White.copy(alpha = 0.62f),
                    fontSize = 14.sp
                )
            }
            IconButton(onClick = onOpenInfo) {
                Icon(Icons.Rounded.Info, contentDescription = "Bilgi", tint = Color.White)
            }
        }

        Row(
            modifier = Modifier.align(Alignment.Center),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(52.dp)
        ) {
            IconButton(onClick = onSeekBack, modifier = Modifier.size(72.dp).testTag(PlayerTestTags.SeekBack)) {
                Icon(Icons.Rounded.Replay10, contentDescription = "10 saniye geri", tint = Color.White, modifier = Modifier.size(44.dp))
            }
            IconButton(
                onClick = onTogglePlay,
                modifier = Modifier
                    .size(96.dp)
                    .testTag(PlayerTestTags.TogglePlay)
                    .background(Color.White.copy(alpha = 0.94f), CircleShape)
            ) {
                Icon(
                    if (isPlaying) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                    contentDescription = if (isPlaying) "Duraklat" else "Oynat",
                    tint = Color.Black,
                    modifier = Modifier.size(56.dp)
                )
            }
            IconButton(onClick = onSeekForward, modifier = Modifier.size(72.dp).testTag(PlayerTestTags.SeekForward)) {
                Icon(Icons.Rounded.Forward10, contentDescription = "10 saniye ileri", tint = Color.White, modifier = Modifier.size(44.dp))
            }
        }

        Column(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .padding(horizontal = 30.dp, vertical = 20.dp)
        ) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(
                    formatTime(positionMs),
                    color = Color.White,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier
                        .testTag(PlayerTestTags.Position)
                        .semantics { stateDescription = positionMs.toString() }
                )
                Text(formatTime(durationMs), color = Color.White.copy(alpha = 0.78f))
            }
            Slider(
                value = positionMs.coerceIn(0L, max(durationMs, 1L)).toFloat(),
                onValueChange = { onScrub(it.toLong()) },
                onValueChangeFinished = onScrubFinished,
                valueRange = 0f..max(durationMs, 1L).toFloat(),
                modifier = Modifier.testTag(PlayerTestTags.Timeline),
                colors = SliderDefaults.colors(
                    thumbColor = Color.White,
                    activeTrackColor = VlcPurple,
                    inactiveTrackColor = Color.White.copy(alpha = 0.25f)
                )
            )
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                ControlPill(Icons.Rounded.Audiotrack, "Ses ve Altyazı", onOpenTracks, PlayerTestTags.Tracks)
                Spacer(Modifier.width(10.dp))
                ControlPill(Icons.Rounded.AspectRatio, "Görüntü", onOpenDisplay)
                Spacer(Modifier.weight(1f))
                ControlPill(Icons.Rounded.Speed, "${speed}x", onOpenSpeed)
                Spacer(Modifier.width(10.dp))
                IconButton(
                    onClick = onOpenInfo,
                    modifier = Modifier
                        .size(52.dp)
                        .background(Color.Black.copy(alpha = 0.52f), CircleShape)
                ) {
                    Icon(Icons.Rounded.MoreHoriz, contentDescription = "Daha fazla", tint = Color.White)
                }
            }
        }
    }
}

@Composable
private fun ControlPill(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    text: String,
    onClick: () -> Unit,
    testTag: String? = null
) {
    Row(
        modifier = Modifier
            .clip(RoundedCornerShape(22.dp))
            .background(Color.Black.copy(alpha = 0.52f))
            .clickable(onClick = onClick)
            .then(if (testTag == null) Modifier else Modifier.testTag(testTag))
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(icon, contentDescription = null, tint = VlcPurpleBright, modifier = Modifier.size(22.dp))
        Spacer(Modifier.width(9.dp))
        Text(text, color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
    }
}

@Composable
fun VlcBottomPanel(
    panel: VlcPanelType,
    audioTracks: List<VlcTrackOption>,
    subtitleTracks: List<VlcTrackOption>,
    speed: Float,
    aspectModeIndex: Int,
    media: PlaybackMedia,
    onClose: () -> Unit,
    onAudioSelected: (VlcTrackOption) -> Unit,
    onSubtitleSelected: (VlcTrackOption) -> Unit,
    onExternalSubtitleSelected: (PlaybackSubtitleTrack) -> Unit,
    allowSubtitleImport: Boolean = false,
    subtitleImporting: Boolean = false,
    onImportSubtitle: () -> Unit = {},
    onSpeedSelected: (Float) -> Unit,
    onAspectSelected: (Int) -> Unit,
    engineLabel: String = "LibVLC 3.6.5"
) {
    Column(
        modifier = Modifier
            .fillMaxWidth(0.62f)
            .height(380.dp)
            .clip(RoundedCornerShape(topStart = 30.dp, topEnd = 30.dp))
            .background(VlcPanel)
            .padding(22.dp)
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                when (panel) {
                    VlcPanelType.Tracks -> "Ses ve Altyazı"
                    VlcPanelType.Speed -> "Oynatma Hızı"
                    VlcPanelType.Display -> "Görüntü Oranı"
                    VlcPanelType.Info -> "Oynatma Bilgileri"
                    else -> ""
                },
                color = Color.White,
                fontSize = 22.sp,
                fontWeight = FontWeight.ExtraBold,
                modifier = Modifier.weight(1f)
            )
            IconButton(onClick = onClose) {
                Icon(Icons.Rounded.Close, contentDescription = "Kapat", tint = Color.White)
            }
        }
        Spacer(Modifier.height(10.dp))

        when (panel) {
            VlcPanelType.Tracks -> {
                LazyColumn(modifier = Modifier.testTag("player-track-list"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    item { PanelSectionTitle(Icons.Rounded.Audiotrack, "Ses") }
                    if (audioTracks.isEmpty()) {
                        item { PanelHint("Ses parçaları hazırlanıyor…") }
                    } else {
                        items(audioTracks, key = { "audio-${it.id}" }) { option ->
                            TrackRow(option, onAudioSelected)
                        }
                    }
                    item { Spacer(Modifier.height(8.dp)); PanelSectionTitle(Icons.Rounded.Subtitles, "Altyazı") }
                    if (allowSubtitleImport) {
                        item {
                            TrackRow(
                                VlcTrackOption(
                                    Int.MIN_VALUE + 2,
                                    if (subtitleImporting) "Altyazı ekleniyor…" else "Telefondan altyazı ekle",
                                    false
                                ),
                                onClick = { if (!subtitleImporting) onImportSubtitle() }
                            )
                        }
                    }
                    items(subtitleTracks, key = { "spu-${it.id}" }) { option ->
                        TrackRow(option, onSubtitleSelected)
                    }
                    items(media.subtitleTracks, key = { "external-${it.id}" }) { track ->
                        TrackRow(
                            VlcTrackOption(Int.MIN_VALUE, cleanTrackLabel(track.label, "Harici altyazı"), false),
                            onClick = { onExternalSubtitleSelected(track) }
                        )
                    }
                    if (!media.aiVttUrl.isNullOrBlank()) {
                        item {
                            TrackRow(
                                VlcTrackOption(Int.MIN_VALUE + 1, "AI Türkçe Altyazı", false),
                                onClick = {
                                    onExternalSubtitleSelected(
                                        PlaybackSubtitleTrack("ai-tr", "AI Türkçe Altyazı", "tr", media.aiVttUrl!!)
                                    )
                                }
                            )
                        }
                    }
                }
            }
            VlcPanelType.Speed -> {
                val speeds = listOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f)
                LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(speeds) { item ->
                        ChoiceChip("${item}x", item == speed) { onSpeedSelected(item) }
                    }
                }
            }
            VlcPanelType.Display -> {
                val modes = listOf("Sığdır", "16:9", "4:3", "Orijinal")
                LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(modes.indices.toList()) { index ->
                        ChoiceChip(modes[index], index == aspectModeIndex) { onAspectSelected(index) }
                    }
                }
            }
            VlcPanelType.Info -> {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    InfoRow("Motor", engineLabel)
                    InfoRow("İçerik", playerTitle(media))
                    InfoRow("Yıl", media.year?.toString() ?: "Bilinmiyor")
                    InfoRow("Kaynak", "Doğrudan akış")
                    InfoRow("Maksimum kalite", "2160p / 4K")
                }
            }
            else -> Unit
        }
    }
}

@Composable
private fun PanelSectionTitle(icon: androidx.compose.ui.graphics.vector.ImageVector, title: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, contentDescription = null, tint = VlcPurpleBright)
        Spacer(Modifier.width(8.dp))
        Text(title, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 16.sp)
    }
}

@Composable
private fun PanelHint(text: String) {
    Text(text, color = VlcMuted, modifier = Modifier.padding(vertical = 10.dp))
}

@Composable
private fun TrackRow(option: VlcTrackOption, onClick: (VlcTrackOption) -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(if (option.selected) VlcPurple.copy(alpha = 0.18f) else Color.White.copy(alpha = 0.045f))
            .clickable { onClick(option) }
            .padding(horizontal = 16.dp, vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(option.label, color = Color.White, modifier = Modifier.weight(1f), maxLines = 2)
        if (option.selected) {
            Icon(Icons.Rounded.Check, contentDescription = "Seçili", tint = VlcPurpleBright)
        }
    }
}

@Composable
private fun ChoiceChip(text: String, selected: Boolean, onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(18.dp))
            .background(if (selected) VlcPurple else Color.White.copy(alpha = 0.075f))
            .clickable(onClick = onClick)
            .padding(horizontal = 20.dp, vertical = 14.dp)
    ) {
        Text(text, color = Color.White, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun InfoRow(label: String, value: String) {
    Row(Modifier.fillMaxWidth()) {
        Text(label, color = VlcMuted, modifier = Modifier.width(150.dp))
        Text(value, color = Color.White, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
    }
}

private fun playerTitle(media: PlaybackMedia): String {
    val base = media.catalogTitle.ifBlank { media.title }
    val episode = if (media.seasonNumber != null && media.episodeNumber != null) {
        "S${media.seasonNumber.toString().padStart(2, '0')}E${media.episodeNumber.toString().padStart(2, '0')}"
    } else null
    return listOfNotNull(base, episode, media.episodeName.takeIf { it.isNotBlank() })
        .joinToString(" – ")
}

private fun cleanTrackLabel(raw: String?, fallback: String): String {
    val text = raw.orEmpty()
        .replace(Regex("(?i)subrip|srt|webvtt|ass|ssa"), "")
        .replace(Regex("[_\\-]+"), " ")
        .replace(Regex("\\s+"), " ")
        .trim()
    return text.ifBlank { fallback }
}

private fun formatTime(ms: Long): String {
    if (ms <= 0L) return "0:00"
    val totalSeconds = ms / 1_000L
    val seconds = totalSeconds % 60
    val minutes = (totalSeconds / 60) % 60
    val hours = totalSeconds / 3_600
    return if (hours > 0) "%d:%02d:%02d".format(hours, minutes, seconds)
    else "%d:%02d".format(minutes, seconds)
}

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

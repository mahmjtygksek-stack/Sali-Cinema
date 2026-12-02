package com.salicinema.app.ui.screens

import android.app.Activity
import android.app.PictureInPictureParams
import android.content.Context
import android.content.ContextWrapper
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.util.Rational
import android.view.LayoutInflater
import android.view.ViewGroup
import androidx.activity.compose.BackHandler
import androidx.annotation.OptIn
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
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
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.MoreHoriz
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PictureInPictureAlt
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Replay10
import androidx.compose.material.icons.rounded.Source
import androidx.compose.material.icons.rounded.Speed
import androidx.compose.material.icons.rounded.Subtitles
import androidx.compose.material.icons.rounded.LockOpen
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import coil3.compose.AsyncImage
import com.salicinema.app.R
import com.salicinema.app.data.PlaybackMedia
import com.salicinema.app.data.PlaybackSubtitleTrack
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import java.util.Locale
import kotlin.math.max
import kotlin.math.min

private const val SEEK_STEP_MS = 10_000L
private const val CONTROLS_HIDE_DELAY_MS = 4_800L
private val PlayerPurple = Color(0xFF8B5CF6)
private val PlayerPurpleBright = Color(0xFFA855F7)
private val PlayerPanelColor = Color(0xF20B0A12)

enum class PremiumPlayerPanel { None, Tracks, Speed, Source, More }

data class AudioTrackOption(
    val id: String,
    val label: String,
    val group: Tracks.Group,
    val trackIndex: Int,
    val selected: Boolean
)

@OptIn(UnstableApi::class)
@Composable
fun PlayerScreen(
    media: PlaybackMedia?,
    onProgress: (positionMs: Long, durationMs: Long) -> Unit,
    onBack: () -> Unit
) {
    if (media == null) {
        PremiumPlayerLoading(null)
        return
    }

    val context = LocalContext.current
    val activity = remember(context) { context.findActivity() }
    val usesRestartableTranscode = remember(media.streamUrl, media.isTranscodedAudio) {
        media.isTranscodedAudio || media.streamUrl.contains("/api/real-debrid/transcode-audio/")
    }
    val initialPositionMs = remember(media.streamUrl, media.resumePositionMs, media.durationMs) {
        media.resumePositionMs
            .coerceAtLeast(0L)
            .let { if (media.durationMs > 0L) min(it, media.durationMs) else it }
    }

    var error by remember(media.streamUrl) { mutableStateOf<String?>(null) }
    var controlsVisible by remember(media.streamUrl) { mutableStateOf(true) }
    var controlsNonce by remember(media.streamUrl) { mutableIntStateOf(0) }
    var isPlaying by remember(media.streamUrl) { mutableStateOf(false) }
    var isBuffering by remember(media.streamUrl) { mutableStateOf(true) }
    var hasRenderedFirstFrame by remember(media.streamUrl) { mutableStateOf(false) }
    var streamOffsetMs by remember(media.streamUrl, initialPositionMs) {
        mutableLongStateOf(if (usesRestartableTranscode) initialPositionMs else 0L)
    }
    var logicalPositionMs by remember(media.streamUrl, initialPositionMs) { mutableLongStateOf(initialPositionMs) }
    var durationMs by remember(media.streamUrl, media.durationMs) {
        mutableLongStateOf(media.durationMs.coerceAtLeast(0L))
    }
    var isScrubbing by remember(media.streamUrl) { mutableStateOf(false) }
    var scrubPositionMs by remember(media.streamUrl, initialPositionMs) { mutableLongStateOf(initialPositionMs) }
    var seekFeedback by remember(media.streamUrl) { mutableStateOf<String?>(null) }
    var activePanel by remember(media.streamUrl) { mutableStateOf(PremiumPlayerPanel.None) }
    var playbackSpeed by remember(media.streamUrl) { mutableStateOf(1f) }
    var resizeMode by remember(media.streamUrl) { mutableIntStateOf(AspectRatioFrameLayout.RESIZE_MODE_FIT) }
    var playerLocked by remember(media.streamUrl) { mutableStateOf(false) }
    var audioOptions by remember(media.streamUrl) { mutableStateOf(emptyList<AudioTrackOption>()) }

    val availableSubtitleTracks = remember(media.streamUrl, media.subtitleTracks, media.aiVttUrl) {
        media.subtitleTracks.ifEmpty {
            media.aiVttUrl?.let {
                listOf(PlaybackSubtitleTrack("ai-tr", "AI Türkçe Altyazı", "tr", it))
            }.orEmpty()
        }
    }
    val initialSubtitleTrack = remember(availableSubtitleTracks) {
        availableSubtitleTracks.firstOrNull { it.language.equals("tr", ignoreCase = true) }
            ?: availableSubtitleTracks.firstOrNull()
    }
    var selectedSubtitleId by remember(media.streamUrl) {
        mutableStateOf(initialSubtitleTrack?.id ?: "off")
    }

    val renderersFactory = remember(context) {
        DefaultRenderersFactory(context)
            .setEnableDecoderFallback(true)
    }

    val player = remember(media.streamUrl, initialPositionMs, renderersFactory) {
        ExoPlayer.Builder(context, renderersFactory)
            .setSeekBackIncrementMs(SEEK_STEP_MS)
            .setSeekForwardIncrementMs(SEEK_STEP_MS)
            .build()
            .apply {
                setMediaItem(buildMediaItem(media, if (usesRestartableTranscode) initialPositionMs else 0L))
                setSubtitleSelection(initialSubtitleTrack)
                playWhenReady = true
                prepare()
                if (!usesRestartableTranscode && initialPositionMs > 0L) seekTo(initialPositionMs)
            }
    }

    fun revealControls() {
        controlsVisible = true
        controlsNonce += 1
    }

    fun closePanels() {
        activePanel = PremiumPlayerPanel.None
    }

    fun toggleControls() {
        if (playerLocked) {
            controlsVisible = true
            controlsNonce += 1
            return
        }
        if (controlsVisible) {
            controlsVisible = false
            closePanels()
        } else {
            revealControls()
        }
    }

    fun selectSubtitle(track: PlaybackSubtitleTrack?) {
        selectedSubtitleId = track?.id ?: "off"
        player.setSubtitleSelection(track)
        closePanels()
        revealControls()
    }

    fun selectAudio(option: AudioTrackOption) {
        player.trackSelectionParameters = player.trackSelectionParameters
            .buildUpon()
            .setOverrideForType(
                TrackSelectionOverride(option.group.mediaTrackGroup, option.trackIndex)
            )
            .build()
        audioOptions = collectAudioOptions(player.currentTracks)
        closePanels()
        revealControls()
    }

    fun setSpeed(speed: Float) {
        playbackSpeed = speed
        player.setPlaybackSpeed(speed)
        closePanels()
        revealControls()
    }

    fun seekToLogical(targetMs: Long, feedbackDeltaMs: Long? = null) {
        val maxPosition = durationMs.takeIf { it > 0L } ?: Long.MAX_VALUE
        val safeTarget = targetMs.coerceIn(0L, maxPosition)
        val shouldResume = player.playWhenReady

        logicalPositionMs = safeTarget
        scrubPositionMs = safeTarget
        error = null
        isBuffering = true

        if (usesRestartableTranscode) {
            streamOffsetMs = safeTarget
            player.setMediaItem(buildMediaItem(media, safeTarget))
            player.prepare()
            player.playWhenReady = shouldResume
        } else {
            streamOffsetMs = 0L
            player.seekTo(safeTarget)
        }

        feedbackDeltaMs?.let {
            seekFeedback = if (it < 0L) "10 sn geri" else "10 sn ileri"
        }
        revealControls()
    }

    fun seekBy(deltaMs: Long) {
        seekToLogical(logicalPositionMs + deltaMs, deltaMs)
    }

    fun retryPlayback() {
        error = null
        hasRenderedFirstFrame = false
        isBuffering = true
        player.prepare()
        player.play()
        revealControls()
    }

    fun enterPip() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            activity?.packageManager?.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE) == true
        ) {
            controlsVisible = false
            closePanels()
            val params = PictureInPictureParams.Builder()
                .setAspectRatio(Rational(16, 9))
                .build()
            activity.enterPictureInPictureMode(params)
        }
    }

    DisposableEffect(player) {
        val listener = object : Player.Listener {
            override fun onIsPlayingChanged(value: Boolean) {
                isPlaying = value
                if (!value && !playerLocked) controlsVisible = true
            }

            override fun onPlaybackStateChanged(state: Int) {
                isBuffering = state == Player.STATE_BUFFERING
                if (state == Player.STATE_READY) error = null
                if (state == Player.STATE_ENDED) {
                    controlsVisible = true
                    onProgress(durationMs, durationMs)
                }
            }

            override fun onTracksChanged(tracks: Tracks) {
                audioOptions = collectAudioOptions(tracks)
            }

            override fun onRenderedFirstFrame() {
                hasRenderedFirstFrame = true
                error = null
            }

            override fun onPlayerError(playbackException: PlaybackException) {
                isBuffering = false
                controlsVisible = true
                closePanels()
                error = playbackException.localizedMessage ?: "Video oynatılamadı."
            }
        }

        player.addListener(listener)
        audioOptions = collectAudioOptions(player.currentTracks)
        onDispose {
            player.removeListener(listener)
            onProgress(logicalPositionMs, durationMs)
            player.release()
        }
    }

    DisposableEffect(activity) {
        activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        val window = activity?.window
        val insetsController = window?.let { WindowCompat.getInsetsController(it, it.decorView) }
        insetsController?.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        insetsController?.hide(WindowInsetsCompat.Type.systemBars())

        onDispose {
            insetsController?.show(WindowInsetsCompat.Type.systemBars())
            activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        }
    }

    LaunchedEffect(player, streamOffsetMs, media.durationMs) {
        while (isActive) {
            val playerPosition = player.currentPosition.coerceAtLeast(0L)
            logicalPositionMs = (streamOffsetMs + playerPosition).coerceAtLeast(0L)

            if (media.durationMs <= 0L) {
                val nativeDuration = player.duration
                if (nativeDuration != C.TIME_UNSET && nativeDuration > 0L) {
                    durationMs = max(durationMs, streamOffsetMs + nativeDuration)
                }
            }

            isBuffering = player.playbackState == Player.STATE_BUFFERING
            delay(200L)
        }
    }

    LaunchedEffect(player, media.mediaKey) {
        while (isActive) {
            delay(5_000L)
            if (logicalPositionMs >= 15_000L) {
                onProgress(logicalPositionMs, durationMs)
            }
        }
    }

    LaunchedEffect(controlsNonce, isPlaying, controlsVisible, activePanel, playerLocked) {
        if (controlsVisible && isPlaying && activePanel == PremiumPlayerPanel.None && !playerLocked) {
            delay(CONTROLS_HIDE_DELAY_MS)
            controlsVisible = false
        }
    }

    LaunchedEffect(player, media.streamUrl, isPlaying, isBuffering, hasRenderedFirstFrame) {
        if (isPlaying && !isBuffering && !hasRenderedFirstFrame) {
            delay(7_000L)
            if (player.isPlaying && !isBuffering && !hasRenderedFirstFrame) {
                error = "Ses oynuyor ancak video karesi oluşmadı. Uyumluluk için TextureView etkin. Devam ederse oynatma bilgilerindeki codec/çözünürlük verisini gönder."
                controlsVisible = true
                closePanels()
            }
        }
    }

    LaunchedEffect(seekFeedback) {
        if (seekFeedback != null) {
            delay(950L)
            seekFeedback = null
        }
    }

    fun exitPlayer() {
        onProgress(logicalPositionMs, durationMs)
        onBack()
    }

    BackHandler {
        when {
            activePanel != PremiumPlayerPanel.None -> closePanels()
            playerLocked -> {
                playerLocked = false
                revealControls()
            }
            else -> exitPlayer()
        }
    }

    val shownPositionMs = if (isScrubbing) scrubPositionMs else logicalPositionMs
    val safeDurationMs = max(durationMs, shownPositionMs + 1L)
    val selectedSubtitleLabel = availableSubtitleTracks
        .firstOrNull { it.id == selectedSubtitleId }
        ?.let(::cleanSubtitleLabel)
        ?: "Kapalı"
    val selectedAudioLabel = audioOptions.firstOrNull { it.selected }?.label ?: "Otomatik"
    val sourceLabel = cleanSourceLabel(media.subtitle)

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
    ) {
        AndroidView(
            factory = { viewContext ->
                (LayoutInflater.from(viewContext)
                    .inflate(R.layout.player_view_texture, null, false) as PlayerView).apply {
                    this.player = player
                    useController = false
                    keepScreenOn = true
                    layoutParams = ViewGroup.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                    setShowBuffering(PlayerView.SHOW_BUFFERING_NEVER)
                    setShutterBackgroundColor(android.graphics.Color.TRANSPARENT)
                    this.resizeMode = resizeMode
                }
            },
            update = {
                it.player = player
                it.resizeMode = resizeMode
            },
            modifier = Modifier.fillMaxSize()
        )

        Box(
            modifier = Modifier
                .fillMaxSize()
                .clickable(
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null
                ) { toggleControls() }
        )

        AnimatedVisibility(
            visible = controlsVisible && !playerLocked,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier.fillMaxSize()
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            0f to Color.Black.copy(alpha = 0.78f),
                            0.35f to Color.Transparent,
                            0.62f to Color.Transparent,
                            1f to Color.Black.copy(alpha = 0.86f)
                        )
                    )
            ) {
                PlayerTopBar(
                    media = media,
                    sourceLabel = sourceLabel,
                    onBack = ::exitPlayer,
                    onInfo = {
                        activePanel = if (activePanel == PremiumPlayerPanel.Source) {
                            PremiumPlayerPanel.None
                        } else {
                            PremiumPlayerPanel.Source
                        }
                        revealControls()
                    }
                )

                Row(
                    modifier = Modifier.align(Alignment.Center),
                    horizontalArrangement = Arrangement.spacedBy(42.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    PlayerCircleButton(
                        onClick = { seekBy(-SEEK_STEP_MS) },
                        contentDescription = "10 saniye geri al"
                    ) {
                        Icon(Icons.Rounded.Replay10, null, modifier = Modifier.size(38.dp))
                    }

                    IconButton(
                        onClick = {
                            if (player.isPlaying) player.pause() else player.play()
                            revealControls()
                        },
                        modifier = Modifier
                            .size(78.dp)
                            .clip(CircleShape)
                            .background(Color.White.copy(alpha = 0.94f))
                            .border(1.dp, Color.White, CircleShape)
                    ) {
                        Icon(
                            if (isPlaying) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                            contentDescription = if (isPlaying) "Duraklat" else "Oynat",
                            tint = Color.Black,
                            modifier = Modifier.size(46.dp)
                        )
                    }

                    PlayerCircleButton(
                        onClick = { seekBy(SEEK_STEP_MS) },
                        contentDescription = "10 saniye ileri al"
                    ) {
                        Icon(Icons.Rounded.Forward10, null, modifier = Modifier.size(38.dp))
                    }
                }

                PlayerBottomControls(
                    modifier = Modifier.align(Alignment.BottomCenter),
                    shownPositionMs = shownPositionMs,
                    safeDurationMs = safeDurationMs,
                    durationMs = durationMs,
                    isScrubbing = isScrubbing,
                    onScrubStart = { value ->
                        isScrubbing = true
                        scrubPositionMs = value
                        revealControls()
                    },
                    onScrubFinished = {
                        val target = scrubPositionMs
                        isScrubbing = false
                        seekToLogical(target)
                    },
                    audioLabel = selectedAudioLabel,
                    subtitleLabel = selectedSubtitleLabel,
                    speed = playbackSpeed,
                    sourceLabel = sourceLabel,
                    onTracks = {
                        activePanel = if (activePanel == PremiumPlayerPanel.Tracks) {
                            PremiumPlayerPanel.None
                        } else {
                            PremiumPlayerPanel.Tracks
                        }
                        revealControls()
                    },
                    onSpeed = {
                        activePanel = if (activePanel == PremiumPlayerPanel.Speed) {
                            PremiumPlayerPanel.None
                        } else {
                            PremiumPlayerPanel.Speed
                        }
                        revealControls()
                    },
                    onSource = {
                        activePanel = if (activePanel == PremiumPlayerPanel.Source) {
                            PremiumPlayerPanel.None
                        } else {
                            PremiumPlayerPanel.Source
                        }
                        revealControls()
                    },
                    onMore = {
                        activePanel = if (activePanel == PremiumPlayerPanel.More) {
                            PremiumPlayerPanel.None
                        } else {
                            PremiumPlayerPanel.More
                        }
                        revealControls()
                    }
                )
            }
        }

        AnimatedVisibility(
            visible = controlsVisible && activePanel != PremiumPlayerPanel.None && !playerLocked,
            enter = slideInVertically(initialOffsetY = { it / 2 }) + fadeIn(),
            exit = slideOutVertically(targetOffsetY = { it / 2 }) + fadeOut(),
            modifier = Modifier.align(Alignment.BottomCenter)
        ) {
            PremiumPlayerSheet(
                panel = activePanel,
                audioOptions = audioOptions,
                selectedSubtitleId = selectedSubtitleId,
                subtitleTracks = availableSubtitleTracks,
                playbackSpeed = playbackSpeed,
                media = media,
                sourceLabel = sourceLabel,
                resizeMode = resizeMode,
                onSelectAudio = ::selectAudio,
                onSelectSubtitle = ::selectSubtitle,
                onSelectSpeed = ::setSpeed,
                onResizeMode = {
                    resizeMode = when (resizeMode) {
                        AspectRatioFrameLayout.RESIZE_MODE_FIT -> AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                        AspectRatioFrameLayout.RESIZE_MODE_ZOOM -> AspectRatioFrameLayout.RESIZE_MODE_FILL
                        else -> AspectRatioFrameLayout.RESIZE_MODE_FIT
                    }
                    closePanels()
                    revealControls()
                },
                onLock = {
                    playerLocked = true
                    controlsVisible = false
                    closePanels()
                },
                onPip = ::enterPip,
                onChangeSource = ::exitPlayer,
                onClose = ::closePanels
            )
        }

        if (playerLocked) {
            Row(
                modifier = Modifier
                    .align(Alignment.CenterStart)
                    .padding(start = 22.dp)
                    .clip(RoundedCornerShape(22.dp))
                    .background(Color.Black.copy(alpha = 0.72f))
                    .border(1.dp, Color.White.copy(alpha = 0.18f), RoundedCornerShape(22.dp))
                    .clickable {
                        playerLocked = false
                        revealControls()
                    }
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Icon(Icons.Rounded.LockOpen, contentDescription = null, tint = Color.White, modifier = Modifier.size(19.dp))
                Text("Kilidi aç", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            }
        }

        seekFeedback?.let { feedback ->
            Row(
                modifier = Modifier
                    .align(Alignment.Center)
                    .padding(top = 128.dp)
                    .clip(RoundedCornerShape(24.dp))
                    .background(Color.Black.copy(alpha = 0.78f))
                    .border(1.dp, Color.White.copy(alpha = 0.16f), RoundedCornerShape(24.dp))
                    .padding(horizontal = 17.dp, vertical = 9.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(7.dp)
            ) {
                Icon(
                    if (feedback.startsWith("10 sn geri")) Icons.Rounded.Replay10 else Icons.Rounded.Forward10,
                    contentDescription = null,
                    tint = PlayerPurpleBright,
                    modifier = Modifier.size(21.dp)
                )
                Text(feedback, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold)
            }
        }

        if (isBuffering && error == null) {
            PremiumBufferingBadge()
        }

        error?.let { message ->
            PremiumPlayerError(
                message = message,
                onRetry = ::retryPlayback,
                onChangeSource = ::exitPlayer
            )
        }
    }
}

@Composable
private fun PremiumPlayerLoading(media: PlaybackMedia?) {
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        media?.backdropUrl?.takeIf { it.isNotBlank() }?.let { backdrop ->
            AsyncImage(
                model = backdrop,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize()
            )
        }
        Box(
            Modifier
                .fillMaxSize()
                .background(
                    Brush.radialGradient(
                        colors = listOf(PlayerPurple.copy(alpha = 0.18f), Color.Black.copy(alpha = 0.92f)),
                        radius = 900f
                    )
                )
        )
        Column(
            modifier = Modifier.align(Alignment.Center),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            CircularProgressIndicator(color = PlayerPurpleBright, strokeWidth = 3.dp, modifier = Modifier.size(40.dp))
            Text(
                "Video hazırlanıyor",
                color = Color.White,
                fontSize = 17.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.padding(top = 17.dp)
            )
            Text(
                "Kaynak bağlantısı kuruluyor",
                color = Color.White.copy(alpha = 0.58f),
                fontSize = 12.sp,
                modifier = Modifier.padding(top = 5.dp)
            )
        }
    }
}

@Composable
private fun PlayerTopBar(
    media: PlaybackMedia,
    sourceLabel: String,
    onBack: () -> Unit,
    onInfo: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 18.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        IconButton(
            onClick = onBack,
            modifier = Modifier
                .size(46.dp)
                .clip(RoundedCornerShape(16.dp))
                .background(Color.Black.copy(alpha = 0.42f))
        ) {
            Icon(
                Icons.AutoMirrored.Rounded.ArrowBack,
                contentDescription = "Oynatıcıyı kapat",
                tint = Color.White,
                modifier = Modifier.size(28.dp)
            )
        }
        Spacer(Modifier.width(13.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(
                media.title,
                color = Color.White,
                fontSize = 17.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                listOfNotNull(
                    media.year?.toString(),
                    sourceLabel.takeIf { it.isNotBlank() }
                ).joinToString("  •  "),
                color = Color.White.copy(alpha = 0.62f),
                fontSize = 11.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
        IconButton(
            onClick = onInfo,
            modifier = Modifier
                .size(44.dp)
                .clip(CircleShape)
                .background(Color.Black.copy(alpha = 0.36f))
        ) {
            Icon(Icons.Rounded.Info, contentDescription = "Oynatma bilgileri", tint = Color.White)
        }
    }
}

@Composable
private fun PlayerBottomControls(
    modifier: Modifier,
    shownPositionMs: Long,
    safeDurationMs: Long,
    durationMs: Long,
    isScrubbing: Boolean,
    onScrubStart: (Long) -> Unit,
    onScrubFinished: () -> Unit,
    audioLabel: String,
    subtitleLabel: String,
    speed: Float,
    sourceLabel: String,
    onTracks: () -> Unit,
    onSpeed: () -> Unit,
    onSource: () -> Unit,
    onMore: () -> Unit
) {
    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 24.dp, vertical = 12.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.Bottom
        ) {
            Text(formatPlayerTime(shownPositionMs), color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            if (isScrubbing) {
                Text(
                    "${formatPlayerTime(shownPositionMs)} konumuna git",
                    color = PlayerPurpleBright,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold
                )
            }
            Text(
                if (durationMs > 0L) formatPlayerTime(durationMs) else "--:--",
                color = Color.White.copy(alpha = 0.7f),
                fontSize = 12.sp
            )
        }

        if (durationMs > 0L) {
            Slider(
                value = shownPositionMs.coerceIn(0L, safeDurationMs).toFloat(),
                onValueChange = { onScrubStart(it.toLong().coerceIn(0L, safeDurationMs)) },
                onValueChangeFinished = onScrubFinished,
                valueRange = 0f..safeDurationMs.toFloat(),
                modifier = Modifier.fillMaxWidth().height(34.dp),
                colors = SliderDefaults.colors(
                    thumbColor = Color.White,
                    activeTrackColor = PlayerPurpleBright,
                    inactiveTrackColor = Color.White.copy(alpha = 0.25f)
                )
            )
        } else {
            Spacer(Modifier.height(14.dp))
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                PremiumControlChip(
                    icon = Icons.Rounded.Audiotrack,
                    label = audioLabel,
                    secondary = subtitleLabel,
                    onClick = onTracks
                )
                PremiumControlChip(
                    icon = Icons.Rounded.Source,
                    label = sourceLabel,
                    onClick = onSource
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                PremiumControlChip(
                    icon = Icons.Rounded.Speed,
                    label = formatSpeed(speed),
                    onClick = onSpeed
                )
                PremiumIconChip(Icons.Rounded.MoreHoriz, "Daha fazla", onMore)
            }
        }
    }
}

@Composable
private fun PremiumControlChip(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    label: String,
    secondary: String? = null,
    onClick: () -> Unit
) {
    Row(
        modifier = Modifier
            .clip(RoundedCornerShape(18.dp))
            .background(Color.Black.copy(alpha = 0.48f))
            .border(1.dp, Color.White.copy(alpha = 0.14f), RoundedCornerShape(18.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Icon(icon, contentDescription = null, tint = PlayerPurpleBright, modifier = Modifier.size(19.dp))
        Column {
            Text(label, color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold, maxLines = 1)
            secondary?.let {
                Text(it, color = Color.White.copy(alpha = 0.55f), fontSize = 9.sp, maxLines = 1)
            }
        }
    }
}

@Composable
private fun PremiumIconChip(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    contentDescription: String,
    onClick: () -> Unit
) {
    IconButton(
        onClick = onClick,
        modifier = Modifier
            .size(42.dp)
            .clip(CircleShape)
            .background(Color.Black.copy(alpha = 0.48f))
            .border(1.dp, Color.White.copy(alpha = 0.14f), CircleShape)
    ) {
        Icon(icon, contentDescription = contentDescription, tint = Color.White, modifier = Modifier.size(22.dp))
    }
}

@Composable
private fun PremiumPlayerSheet(
    panel: PremiumPlayerPanel,
    audioOptions: List<AudioTrackOption>,
    selectedSubtitleId: String,
    subtitleTracks: List<PlaybackSubtitleTrack>,
    playbackSpeed: Float,
    media: PlaybackMedia,
    sourceLabel: String,
    resizeMode: Int,
    onSelectAudio: (AudioTrackOption) -> Unit,
    onSelectSubtitle: (PlaybackSubtitleTrack?) -> Unit,
    onSelectSpeed: (Float) -> Unit,
    onResizeMode: () -> Unit,
    onLock: () -> Unit,
    onPip: () -> Unit,
    onChangeSource: () -> Unit,
    onClose: () -> Unit
) {
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .fillMaxHeight(0.66f)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        shape = RoundedCornerShape(28.dp),
        colors = CardDefaults.cardColors(containerColor = PlayerPanelColor),
        border = BorderStroke(1.dp, Color.White.copy(alpha = 0.13f)),
        elevation = CardDefaults.cardElevation(defaultElevation = 16.dp)
    ) {
        Column(Modifier.fillMaxSize()) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(start = 22.dp, top = 15.dp, end = 12.dp, bottom = 7.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    when (panel) {
                        PremiumPlayerPanel.Tracks -> "Ses ve Altyazı"
                        PremiumPlayerPanel.Speed -> "Oynatma Hızı"
                        PremiumPlayerPanel.Source -> "Oynatma Bilgileri"
                        PremiumPlayerPanel.More -> "Daha Fazla"
                        else -> ""
                    },
                    color = Color.White,
                    fontSize = 19.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.weight(1f)
                )
                IconButton(onClick = onClose) {
                    Icon(Icons.Rounded.Close, contentDescription = "Kapat", tint = Color.White.copy(alpha = 0.74f))
                }
            }

            when (panel) {
                PremiumPlayerPanel.Tracks -> TracksPanel(
                    audioOptions = audioOptions,
                    selectedSubtitleId = selectedSubtitleId,
                    subtitleTracks = subtitleTracks,
                    onSelectAudio = onSelectAudio,
                    onSelectSubtitle = onSelectSubtitle
                )
                PremiumPlayerPanel.Speed -> SpeedPanel(playbackSpeed, onSelectSpeed)
                PremiumPlayerPanel.Source -> SourcePanel(media, sourceLabel, onChangeSource)
                PremiumPlayerPanel.More -> MorePanel(
                    resizeMode = resizeMode,
                    onResizeMode = onResizeMode,
                    onLock = onLock,
                    onPip = onPip
                )
                PremiumPlayerPanel.None -> Unit
            }
        }
    }
}

@Composable
private fun TracksPanel(
    audioOptions: List<AudioTrackOption>,
    selectedSubtitleId: String,
    subtitleTracks: List<PlaybackSubtitleTrack>,
    onSelectAudio: (AudioTrackOption) -> Unit,
    onSelectSubtitle: (PlaybackSubtitleTrack?) -> Unit
) {
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 22.dp, end = 22.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        item {
            PanelSectionTitle("SES")
            if (audioOptions.isEmpty()) {
                PanelEmptyText("Ses parçası bilgisi hazırlanıyor veya bu kaynak tek ses içeriyor.")
            }
        }
        items(audioOptions, key = { it.id }) { option ->
            PremiumChoiceRow(
                title = option.label,
                subtitle = if (option.selected) "Şu anda kullanılıyor" else null,
                selected = option.selected,
                icon = Icons.Rounded.Audiotrack,
                onClick = { onSelectAudio(option) }
            )
        }
        item {
            Spacer(Modifier.height(8.dp))
            PanelSectionTitle("ALTYAZI")
        }
        item {
            PremiumChoiceRow(
                title = "Kapalı",
                subtitle = "Altyazı gösterme",
                selected = selectedSubtitleId == "off",
                icon = Icons.Rounded.Subtitles,
                onClick = { onSelectSubtitle(null) }
            )
        }
        items(subtitleTracks, key = { it.id }) { track ->
            PremiumChoiceRow(
                title = cleanSubtitleLabel(track),
                subtitle = subtitleSourceLabel(track),
                selected = selectedSubtitleId == track.id,
                icon = Icons.Rounded.Subtitles,
                onClick = { onSelectSubtitle(track) }
            )
        }
        if (subtitleTracks.isEmpty()) {
            item { PanelEmptyText("Bu kaynakta kullanılabilir altyazı bulunamadı.") }
        }
    }
}

@Composable
private fun SpeedPanel(currentSpeed: Float, onSelectSpeed: (Float) -> Unit) {
    val speeds = listOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 1.75f, 2f)
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 22.dp, end = 22.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(5.dp)
    ) {
        items(speeds) { speed ->
            PremiumChoiceRow(
                title = formatSpeed(speed),
                subtitle = when (speed) {
                    1f -> "Normal hız"
                    0.5f, 0.75f -> "Daha yavaş"
                    else -> "Daha hızlı"
                },
                selected = currentSpeed == speed,
                icon = Icons.Rounded.Speed,
                onClick = { onSelectSpeed(speed) }
            )
        }
    }
}

@Composable
private fun SourcePanel(media: PlaybackMedia, sourceLabel: String, onChangeSource: () -> Unit) {
    Column(
        modifier = Modifier.fillMaxSize().padding(horizontal = 22.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        InfoRow("İçerik", media.title)
        media.year?.let { InfoRow("Yıl", it.toString()) }
        InfoRow("Kalite", sourceLabel)
        InfoRow("Ses modu", if (media.isTranscodedAudio) "Uyumluluk sesi" else "Orijinal akış")
        InfoRow("Kaynak", cleanTechnicalFilename(media.subtitle))
        Spacer(Modifier.weight(1f))
        Button(
            onClick = onChangeSource,
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(18.dp),
            colors = ButtonDefaults.buttonColors(containerColor = PlayerPurple, contentColor = Color.White)
        ) {
            Icon(Icons.Rounded.Source, contentDescription = null)
            Spacer(Modifier.width(9.dp))
            Text("Kaynağı değiştir", fontWeight = FontWeight.Bold)
        }
        Spacer(Modifier.height(8.dp))
    }
}

@Composable
private fun MorePanel(
    resizeMode: Int,
    onResizeMode: () -> Unit,
    onLock: () -> Unit,
    onPip: () -> Unit
) {
    Column(
        modifier = Modifier.fillMaxSize().padding(horizontal = 22.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(9.dp)
    ) {
        PremiumActionRow(
            icon = Icons.Rounded.AspectRatio,
            title = "Görüntü oranı",
            subtitle = resizeModeLabel(resizeMode),
            onClick = onResizeMode
        )
        PremiumActionRow(
            icon = Icons.Rounded.Lock,
            title = "Ekranı kilitle",
            subtitle = "Yanlışlıkla dokunmayı engelle",
            onClick = onLock
        )
        PremiumActionRow(
            icon = Icons.Rounded.PictureInPictureAlt,
            title = "Resim içinde resim",
            subtitle = "Diğer uygulamaları kullanırken izlemeye devam et",
            onClick = onPip
        )
    }
}

@Composable
private fun PanelSectionTitle(title: String) {
    Text(
        title,
        color = PlayerPurpleBright,
        fontSize = 10.sp,
        fontWeight = FontWeight.ExtraBold,
        letterSpacing = 1.6.sp,
        modifier = Modifier.padding(top = 7.dp, bottom = 6.dp)
    )
}

@Composable
private fun PanelEmptyText(text: String) {
    Text(
        text,
        color = Color.White.copy(alpha = 0.52f),
        fontSize = 12.sp,
        modifier = Modifier.padding(vertical = 11.dp)
    )
}

@Composable
private fun PremiumChoiceRow(
    title: String,
    subtitle: String?,
    selected: Boolean,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    onClick: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(if (selected) PlayerPurple.copy(alpha = 0.18f) else Color.White.copy(alpha = 0.035f))
            .border(
                1.dp,
                if (selected) PlayerPurpleBright.copy(alpha = 0.62f) else Color.White.copy(alpha = 0.07f),
                RoundedCornerShape(18.dp)
            )
            .clickable(onClick = onClick)
            .padding(horizontal = 15.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(icon, contentDescription = null, tint = if (selected) PlayerPurpleBright else Color.White.copy(alpha = 0.62f))
        Spacer(Modifier.width(13.dp))
        Column(Modifier.weight(1f)) {
            Text(title, color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
            subtitle?.let {
                Text(it, color = Color.White.copy(alpha = 0.48f), fontSize = 10.sp, maxLines = 1)
            }
        }
        if (selected) {
            Icon(Icons.Rounded.Check, contentDescription = null, tint = PlayerPurpleBright, modifier = Modifier.size(22.dp))
        }
    }
}

@Composable
private fun PremiumActionRow(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    title: String,
    subtitle: String,
    onClick: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(20.dp))
            .background(Color.White.copy(alpha = 0.045f))
            .border(1.dp, Color.White.copy(alpha = 0.08f), RoundedCornerShape(20.dp))
            .clickable(onClick = onClick)
            .padding(16.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            modifier = Modifier.size(44.dp).clip(RoundedCornerShape(15.dp)).background(PlayerPurple.copy(alpha = 0.18f)),
            contentAlignment = Alignment.Center
        ) {
            Icon(icon, contentDescription = null, tint = PlayerPurpleBright)
        }
        Spacer(Modifier.width(14.dp))
        Column {
            Text(title, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 14.sp)
            Text(subtitle, color = Color.White.copy(alpha = 0.5f), fontSize = 11.sp, modifier = Modifier.padding(top = 2.dp))
        }
    }
}

@Composable
private fun InfoRow(label: String, value: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(Color.White.copy(alpha = 0.04f))
            .padding(horizontal = 15.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(label, color = Color.White.copy(alpha = 0.48f), fontSize = 11.sp, modifier = Modifier.width(92.dp))
        Text(value, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun PremiumBufferingBadge() {
    Row(
        modifier = Modifier
            .fillMaxSize()
            .padding(bottom = 124.dp),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Row(
            modifier = Modifier
                .clip(RoundedCornerShape(24.dp))
                .background(Color.Black.copy(alpha = 0.72f))
                .border(1.dp, Color.White.copy(alpha = 0.14f), RoundedCornerShape(24.dp))
                .padding(horizontal = 16.dp, vertical = 11.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(11.dp)
        ) {
            CircularProgressIndicator(color = PlayerPurpleBright, strokeWidth = 2.5.dp, modifier = Modifier.size(24.dp))
            Column {
                Text("Video hazırlanıyor", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                Text("Akış dengeleniyor", color = Color.White.copy(alpha = 0.5f), fontSize = 9.sp)
            }
        }
    }
}

@Composable
private fun PremiumPlayerError(
    message: String,
    onRetry: () -> Unit,
    onChangeSource: () -> Unit
) {
    Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.62f)), contentAlignment = Alignment.Center) {
        Card(
            modifier = Modifier.width(430.dp),
            shape = RoundedCornerShape(26.dp),
            colors = CardDefaults.cardColors(containerColor = Color(0xF21A0E18)),
            border = BorderStroke(1.dp, Color(0xFFFF5E7D).copy(alpha = 0.38f))
        ) {
            Column(Modifier.padding(22.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text("Oynatma kesildi", color = Color.White, fontSize = 19.sp, fontWeight = FontWeight.Bold)
                Text(
                    message,
                    color = Color.White.copy(alpha = 0.62f),
                    fontSize = 12.sp,
                    modifier = Modifier.padding(top = 8.dp),
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis
                )
                Row(Modifier.padding(top = 18.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Button(
                        onClick = onRetry,
                        shape = RoundedCornerShape(16.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = PlayerPurple, contentColor = Color.White)
                    ) {
                        Icon(Icons.Rounded.Refresh, contentDescription = null)
                        Spacer(Modifier.width(7.dp))
                        Text("Tekrar dene")
                    }
                    Button(
                        onClick = onChangeSource,
                        shape = RoundedCornerShape(16.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = Color.White.copy(alpha = 0.1f), contentColor = Color.White)
                    ) {
                        Icon(Icons.Rounded.Source, contentDescription = null)
                        Spacer(Modifier.width(7.dp))
                        Text("Kaynak değiştir")
                    }
                }
            }
        }
    }
}

@Composable
private fun PlayerCircleButton(
    onClick: () -> Unit,
    contentDescription: String,
    content: @Composable () -> Unit
) {
    IconButton(
        onClick = onClick,
        modifier = Modifier
            .size(58.dp)
            .clip(CircleShape)
            .background(Color.Black.copy(alpha = 0.26f))
    ) {
        Box(contentAlignment = Alignment.Center) {
            content()
            Text(contentDescription, color = Color.Transparent, fontSize = 1.sp)
        }
    }
}

private fun buildMediaItem(media: PlaybackMedia, startMs: Long): MediaItem {
    val videoUrl = if (startMs > 500L) withPlaybackStart(media.streamUrl, startMs) else media.streamUrl
    val tracks = media.subtitleTracks.ifEmpty {
        media.aiVttUrl?.let {
            listOf(PlaybackSubtitleTrack("ai-tr", "AI Türkçe Altyazı", "tr", it))
        }.orEmpty()
    }
    val subtitles = tracks.map { track ->
        val subtitleUrl = if (startMs > 500L) withPlaybackStart(track.url, startMs) else track.url
        MediaItem.SubtitleConfiguration.Builder(Uri.parse(subtitleUrl))
            .setMimeType(MimeTypes.TEXT_VTT)
            .setLanguage(track.language)
            .setLabel(cleanSubtitleLabel(track))
            .build()
    }

    return MediaItem.Builder()
        .setUri(videoUrl)
        .setMediaId(media.title)
        .setSubtitleConfigurations(subtitles)
        .build()
}

private fun ExoPlayer.setSubtitleSelection(track: PlaybackSubtitleTrack?) {
    val builder = trackSelectionParameters
        .buildUpon()
        .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, track == null)
        .clearOverridesOfType(C.TRACK_TYPE_TEXT)
    if (track != null) {
        builder.setPreferredTextLanguage(track.language)
    }
    trackSelectionParameters = builder.build()
}

private fun collectAudioOptions(tracks: Tracks): List<AudioTrackOption> = tracks.groups
    .filter { it.type == C.TRACK_TYPE_AUDIO }
    .flatMapIndexed { groupIndex, group ->
        (0 until group.length).map { trackIndex ->
            val format = group.getTrackFormat(trackIndex)
            AudioTrackOption(
                id = "$groupIndex-$trackIndex-${format.id.orEmpty()}",
                label = audioFormatLabel(format.language, format.channelCount, format.sampleMimeType, trackIndex),
                group = group,
                trackIndex = trackIndex,
                selected = group.isTrackSelected(trackIndex)
            )
        }
    }

private fun audioFormatLabel(language: String?, channelCount: Int, mimeType: String?, index: Int): String {
    val languageLabel = languageDisplayName(language).ifBlank { "Ses ${index + 1}" }
    val channelLabel = when {
        channelCount >= 8 -> "7.1"
        channelCount >= 6 -> "5.1"
        channelCount == 2 -> "Stereo"
        channelCount == 1 -> "Mono"
        else -> null
    }
    val codecLabel = when {
        mimeType?.contains("eac3", ignoreCase = true) == true -> "Dolby Digital Plus"
        mimeType?.contains("ac3", ignoreCase = true) == true -> "Dolby Digital"
        mimeType?.contains("truehd", ignoreCase = true) == true -> "Dolby TrueHD"
        mimeType?.contains("aac", ignoreCase = true) == true -> "AAC"
        mimeType?.contains("opus", ignoreCase = true) == true -> "Opus"
        else -> null
    }
    return listOfNotNull(languageLabel, channelLabel, codecLabel).joinToString(" • ")
}

private fun cleanSubtitleLabel(track: PlaybackSubtitleTrack): String {
    if (track.id == "ai-tr" || track.label.contains("AI", ignoreCase = true)) return "Türkçe • Yapay zekâ"
    val language = languageDisplayName(track.language)
    val raw = track.label
        .replace(Regex("(?i)\\bSUBRIP\\b|\\bSRT\\b|\\bWEBVTT\\b|\\bVTT\\b|\\bUTF-?8\\b"), "")
        .replace(Regex("\\s*[-–|]\\s*"), " ")
        .replace(Regex("\\s+"), " ")
        .trim()
    val accessibility = when {
        raw.contains("SDH", ignoreCase = true) -> "SDH"
        raw.contains("forced", ignoreCase = true) || raw.contains("zorunlu", ignoreCase = true) -> "Zorunlu"
        else -> null
    }
    return listOfNotNull(language.ifBlank { null }, accessibility)
        .joinToString(" • ")
        .ifBlank { raw.ifBlank { "Altyazı" } }
}

private fun subtitleSourceLabel(track: PlaybackSubtitleTrack): String = when {
    track.id == "ai-tr" || track.label.contains("AI", ignoreCase = true) -> "Otomatik Türkçe çeviri"
    track.id.startsWith("embedded") -> "Videoya gömülü altyazı"
    track.id.startsWith("catalog") -> "Altyazı kütüphanesi"
    else -> "Kullanılabilir altyazı"
}

private fun languageDisplayName(code: String?): String {
    if (code.isNullOrBlank() || code.equals("und", ignoreCase = true)) return ""
    return runCatching {
        Locale.forLanguageTag(code).getDisplayLanguage(Locale("tr", "TR"))
            .replaceFirstChar { if (it.isLowerCase()) it.titlecase(Locale("tr", "TR")) else it.toString() }
    }.getOrDefault(code.uppercase(Locale.ROOT))
}

private fun cleanSourceLabel(filename: String): String {
    if (filename.isBlank()) return "Otomatik kalite"
    val values = buildList {
        when {
            filename.contains("2160", true) || filename.contains("4K", true) -> add("4K")
            filename.contains("1080", true) -> add("1080p")
            filename.contains("720", true) -> add("720p")
        }
        when {
            filename.contains("Dolby.Vision", true) || filename.contains("DV", true) -> add("Dolby Vision")
            filename.contains("HDR", true) -> add("HDR")
        }
        when {
            filename.contains("Atmos", true) -> add("Atmos")
            filename.contains("7.1", true) -> add("7.1")
            filename.contains("5.1", true) -> add("5.1")
        }
    }
    return values.distinct().joinToString(" • ").ifBlank { "Otomatik kalite" }
}

private fun cleanTechnicalFilename(filename: String): String {
    if (filename.isBlank()) return "SALI Cinema akışı"
    return filename
        .substringAfterLast('/')
        .replace(Regex("[._]+"), " ")
        .replace(Regex("\\s+"), " ")
        .trim()
        .take(110)
}

private fun resizeModeLabel(mode: Int): String = when (mode) {
    AspectRatioFrameLayout.RESIZE_MODE_ZOOM -> "Ekranı doldur"
    AspectRatioFrameLayout.RESIZE_MODE_FILL -> "Esneterek doldur"
    else -> "Orijinal oran"
}

private fun formatSpeed(speed: Float): String = if (speed == speed.toInt().toFloat()) {
    "${speed.toInt()}.0x"
} else {
    "${speed}x"
}

private fun withPlaybackStart(url: String, startMs: Long): String = Uri.parse(url)
    .buildUpon()
    .appendQueryParameter("start", String.format(Locale.US, "%.3f", startMs / 1000.0))
    .build()
    .toString()

private fun formatPlayerTime(milliseconds: Long): String {
    val totalSeconds = milliseconds.coerceAtLeast(0L) / 1000L
    val hours = totalSeconds / 3600L
    val minutes = (totalSeconds % 3600L) / 60L
    val seconds = totalSeconds % 60L
    return if (hours > 0L) {
        "%d:%02d:%02d".format(hours, minutes, seconds)
    } else {
        "%d:%02d".format(minutes, seconds)
    }
}

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

package com.salicinema.app.ui.screens

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.pm.ActivityInfo
import android.net.Uri
import android.view.ViewGroup
import androidx.activity.compose.BackHandler
import androidx.annotation.OptIn
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Forward10
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Replay10
import androidx.compose.material.icons.rounded.Subtitles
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import com.salicinema.app.data.PlaybackMedia
import com.salicinema.app.data.PlaybackSubtitleTrack
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import java.util.Locale
import kotlin.math.max
import kotlin.math.min

private const val SEEK_STEP_MS = 10_000L
private const val CONTROLS_HIDE_DELAY_MS = 5_200L

@OptIn(UnstableApi::class)
@Composable
fun PlayerScreen(
    media: PlaybackMedia?,
    onProgress: (positionMs: Long, durationMs: Long) -> Unit,
    onBack: () -> Unit
) {
    if (media == null) {
        Box(Modifier.fillMaxSize().background(Color.Black), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                CircularProgressIndicator(color = Color(0xFF32E6A1), strokeWidth = 3.dp)
                Text("Oynatıcı hazırlanıyor...", color = Color.White, modifier = Modifier.padding(top = 14.dp))
            }
        }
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
    var subtitleMenuVisible by remember(media.streamUrl) { mutableStateOf(false) }
    var playbackSpeed by remember(media.streamUrl) { mutableStateOf(1f) }

    val player = remember(media.streamUrl, initialPositionMs) {
        ExoPlayer.Builder(context)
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

    fun toggleControls() {
        if (controlsVisible) {
            controlsVisible = false
            subtitleMenuVisible = false
        } else {
            revealControls()
        }
    }

    fun selectSubtitle(track: PlaybackSubtitleTrack?) {
        selectedSubtitleId = track?.id ?: "off"
        player.setSubtitleSelection(track)
        subtitleMenuVisible = false
        revealControls()
    }

    fun cyclePlaybackSpeed() {
        val nextSpeed = when (playbackSpeed) {
            1f -> 1.25f
            1.25f -> 1.5f
            1.5f -> 2f
            else -> 1f
        }
        playbackSpeed = nextSpeed
        player.setPlaybackSpeed(nextSpeed)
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
            seekFeedback = if (it < 0L) "-10 sn" else "+10 sn"
        }
        revealControls()
    }

    fun seekBy(deltaMs: Long) {
        seekToLogical(logicalPositionMs + deltaMs, deltaMs)
    }

    DisposableEffect(player) {
        val listener = object : Player.Listener {
            override fun onIsPlayingChanged(value: Boolean) {
                isPlaying = value
                if (!value) controlsVisible = true
            }

            override fun onPlaybackStateChanged(state: Int) {
                isBuffering = state == Player.STATE_BUFFERING
                if (state == Player.STATE_READY) error = null
                if (state == Player.STATE_ENDED) {
                    controlsVisible = true
                    onProgress(durationMs, durationMs)
                }
            }

            override fun onPlayerError(playbackException: PlaybackException) {
                isBuffering = false
                controlsVisible = true
                error = playbackException.localizedMessage ?: "Video oynatilamadi."
            }
        }

        player.addListener(listener)
        onDispose {
            player.removeListener(listener)
            onProgress(logicalPositionMs, durationMs)
            player.release()
        }
    }

    DisposableEffect(activity) {
        activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        onDispose {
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

    LaunchedEffect(controlsNonce, isPlaying, controlsVisible, subtitleMenuVisible) {
        if (controlsVisible && isPlaying && !subtitleMenuVisible) {
            delay(CONTROLS_HIDE_DELAY_MS)
            controlsVisible = false
        }
    }

    LaunchedEffect(seekFeedback) {
        if (seekFeedback != null) {
            delay(800L)
            seekFeedback = null
        }
    }

    fun exitPlayer() {
        onProgress(logicalPositionMs, durationMs)
        onBack()
    }

    BackHandler(onBack = ::exitPlayer)

    val shownPositionMs = if (isScrubbing) scrubPositionMs else logicalPositionMs
    val safeDurationMs = max(durationMs, shownPositionMs + 1L)

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
    ) {
        AndroidView(
            factory = { viewContext ->
                PlayerView(viewContext).apply {
                    this.player = player
                    useController = false
                    keepScreenOn = true
                    layoutParams = ViewGroup.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                    setShowBuffering(PlayerView.SHOW_BUFFERING_NEVER)
                    setShutterBackgroundColor(android.graphics.Color.BLACK)
                }
            },
            update = { it.player = player },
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
            visible = controlsVisible,
            modifier = Modifier.fillMaxSize()
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            listOf(
                                Color.Black.copy(alpha = 0.58f),
                                Color.Transparent,
                                Color.Black.copy(alpha = 0.68f)
                            )
                        )
                    )
            ) {
                Row(
                    modifier = Modifier
                        .align(Alignment.TopStart)
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    IconButton(
                        onClick = ::exitPlayer,
                        modifier = Modifier.size(48.dp)
                    ) {
                        Icon(
                            Icons.AutoMirrored.Rounded.ArrowBack,
                            contentDescription = "Oynaticiyi kapat",
                            tint = Color.White,
                            modifier = Modifier.size(29.dp)
                        )
                    }
                    Spacer(Modifier.width(8.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(media.title, color = Color.White, fontSize = 17.sp, maxLines = 1)
                        if (media.subtitle.isNotBlank()) {
                            Text(
                                media.subtitle,
                                color = Color.White.copy(alpha = 0.58f),
                                fontSize = 11.sp,
                                maxLines = 1
                            )
                        }
                    }
                }

                Row(
                    modifier = Modifier.align(Alignment.Center),
                    horizontalArrangement = Arrangement.spacedBy(42.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    PlayerCircleButton(
                        onClick = { seekBy(-SEEK_STEP_MS) },
                        contentDescription = "10 saniye geri al"
                    ) {
                        Icon(Icons.Rounded.Replay10, null, modifier = Modifier.size(36.dp))
                    }

                    IconButton(
                        onClick = {
                            if (player.isPlaying) player.pause() else player.play()
                            revealControls()
                        },
                        modifier = Modifier
                            .size(76.dp)
                            .clip(CircleShape)
                            .background(Color.Black.copy(alpha = 0.28f))
                            .border(1.dp, Color.White.copy(alpha = 0.88f), CircleShape)
                    ) {
                        Icon(
                            if (isPlaying) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                            contentDescription = if (isPlaying) "Duraklat" else "Oynat",
                            tint = Color.White,
                            modifier = Modifier.size(44.dp)
                        )
                    }

                    PlayerCircleButton(
                        onClick = { seekBy(SEEK_STEP_MS) },
                        contentDescription = "10 saniye ileri al"
                    ) {
                        Icon(Icons.Rounded.Forward10, null, modifier = Modifier.size(36.dp))
                    }
                }

                Column(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .fillMaxWidth()
                        .padding(horizontal = 24.dp, vertical = 12.dp)
                ) {
                    AnimatedVisibility(visible = subtitleMenuVisible) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.End
                        ) {
                            Column(
                                modifier = Modifier
                                    .width(270.dp)
                                    .clip(RoundedCornerShape(14.dp))
                                    .background(Color(0xEE151519))
                                    .padding(vertical = 8.dp)
                            ) {
                                Text(
                                    text = "Altyazı",
                                    color = Color.White.copy(alpha = 0.62f),
                                    fontSize = 12.sp,
                                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp)
                                )
                                SubtitleChoice(
                                    label = "Kapalı",
                                    selected = selectedSubtitleId == "off",
                                    onClick = { selectSubtitle(null) }
                                )
                                availableSubtitleTracks.forEach { track ->
                                    SubtitleChoice(
                                        label = track.label,
                                        selected = selectedSubtitleId == track.id,
                                        onClick = { selectSubtitle(track) }
                                    )
                                }
                                if (availableSubtitleTracks.isEmpty()) {
                                    Text(
                                        text = "Bu videoda altyazı bulunamadı.",
                                        color = Color.White.copy(alpha = 0.5f),
                                        fontSize = 12.sp,
                                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp)
                                    )
                                }
                            }
                        }
                    }

                    if (durationMs > 0L) {
                        Slider(
                            value = shownPositionMs.coerceIn(0L, safeDurationMs).toFloat(),
                            onValueChange = {
                                isScrubbing = true
                                scrubPositionMs = it.toLong().coerceIn(0L, safeDurationMs)
                                revealControls()
                            },
                            onValueChangeFinished = {
                                val target = scrubPositionMs
                                isScrubbing = false
                                seekToLogical(target)
                            },
                            valueRange = 0f..safeDurationMs.toFloat(),
                            colors = SliderDefaults.colors(
                                thumbColor = Color(0xFF32E6A1),
                                activeTrackColor = Color(0xFF32E6A1),
                                inactiveTrackColor = Color.White.copy(alpha = 0.26f)
                            )
                        )
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(formatPlayerTime(shownPositionMs), color = Color.White, fontSize = 12.sp)
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(18.dp))
                                .background(
                                    if (selectedSubtitleId == "off") Color.White.copy(alpha = 0.08f)
                                    else Color.White.copy(alpha = 0.16f)
                                )
                                .clickable {
                                    subtitleMenuVisible = !subtitleMenuVisible
                                    revealControls()
                                }
                                .padding(horizontal = 12.dp, vertical = 7.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(7.dp)
                        ) {
                            Icon(
                                Icons.Rounded.Subtitles,
                                contentDescription = "Altyazı seçenekleri",
                                tint = if (selectedSubtitleId == "off") Color.White.copy(alpha = 0.66f)
                                else Color(0xFF32E6A1),
                                modifier = Modifier.size(20.dp)
                            )
                            Text(
                                text = availableSubtitleTracks
                                    .firstOrNull { it.id == selectedSubtitleId }
                                    ?.label
                                    ?.take(22)
                                    ?: "Altyazı",
                                color = Color.White,
                                fontSize = 12.sp,
                                maxLines = 1
                            )
                        }
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "${playbackSpeed}x",
                                color = Color.White,
                                fontSize = 12.sp,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(18.dp))
                                    .background(Color.White.copy(alpha = 0.10f))
                                    .clickable { cyclePlaybackSpeed() }
                                    .padding(horizontal = 14.dp, vertical = 8.dp)
                            )
                            Text(
                                if (durationMs > 0L) formatPlayerTime(durationMs) else "--:--",
                                color = Color.White.copy(alpha = 0.72f),
                                fontSize = 12.sp
                            )
                        }
                    }
                }
            }
        }

        seekFeedback?.let { feedback ->
            Text(
                text = feedback,
                color = Color.White,
                fontSize = 15.sp,
                modifier = Modifier
                    .align(Alignment.Center)
                    .padding(top = 120.dp)
                    .clip(RoundedCornerShape(22.dp))
                    .background(Color.Black.copy(alpha = 0.76f))
                    .padding(horizontal = 16.dp, vertical = 8.dp)
            )
        }

        if (isBuffering) {
            CircularProgressIndicator(
                modifier = Modifier.align(Alignment.Center).size(34.dp),
                color = Color.White,
                strokeWidth = 3.dp
            )
        }

        error?.let {
            Text(
                text = it,
                color = Color.White,
                modifier = Modifier
                    .align(Alignment.Center)
                    .background(Color(0xCC401219), RoundedCornerShape(18.dp))
                    .padding(horizontal = 18.dp, vertical = 12.dp)
            )
        }
    }
}

@Composable
private fun SubtitleChoice(
    label: String,
    selected: Boolean,
    onClick: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        if (selected) {
            Icon(
                Icons.Rounded.Check,
                contentDescription = null,
                tint = Color(0xFF32E6A1),
                modifier = Modifier.size(20.dp)
            )
        } else {
            Spacer(Modifier.size(20.dp))
        }
        Spacer(Modifier.width(10.dp))
        Text(label, color = Color.White, fontSize = 14.sp, maxLines = 1)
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
            .background(Color.Transparent)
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
                .setLabel(track.label)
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
    if (track != null) builder.setPreferredTextLanguage(track.language)
    trackSelectionParameters = builder.build()
}

private fun withPlaybackStart(url: String, startMs: Long): String = Uri.parse(url)
    .buildUpon()
    .appendQueryParameter("start", String.format(Locale.US, "%.3f", startMs / 1000.0))
    .build()
    .toString()

private fun formatPlayerTime(milliseconds: Long): String {
    val totalSeconds = (milliseconds.coerceAtLeast(0L) / 1000L)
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

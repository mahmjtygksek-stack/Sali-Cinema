package com.salicinema.app.ui

import android.app.Application
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.google.gson.Gson
import com.salicinema.app.data.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.File
import java.security.MessageDigest

data class DeviceFilm(
    val id: String, val title: String, val uri: String = "", val bytes: Long = 0,
    val positionMs: Long = 0, val durationMs: Long = 0, val remote: Boolean = false
)
data class DeviceFilmList(val items: List<DeviceFilm> = emptyList())
data class DeviceFilmSource(val streamUrl: String, val nativeSessionId: String, val title: String,
    val id: String, val positionMs: Long = 0, val durationMs: Long = 0)
data class DeviceFilmProgress(val positionMs: Long, val durationMs: Long)

class DeviceMediaViewModel(application: Application) : AndroidViewModel(application) {
    private val context = application
    private val preferences = application.getSharedPreferences("device-films", 0)
    private val gson = Gson()
    private val storageLock = kotlinx.coroutines.sync.Mutex()
    private val backend = BackendStore(application)
    private val repository = SaliRepository()
    private val _films = MutableStateFlow<List<DeviceFilm>>(emptyList())
    val films = _films.asStateFlow()
    private val _playback = MutableStateFlow<PlaybackMedia?>(null)
    val playback = _playback.asStateFlow()
    val busy = MutableStateFlow(false)
    val message = MutableStateFlow("")
    private var selected: DeviceFilm? = null
    private val videoExtensions = setOf("mkv", "mp4", "m4v", "mov", "avi", "webm", "ts", "m2ts")

    init { refresh(false) }
    private fun localFilms(): List<DeviceFilm> = runCatching {
        gson.fromJson(preferences.getString("films", "[]"), Array<DeviceFilm>::class.java).toList()
    }.getOrDefault(emptyList())
    private fun save(items: List<DeviceFilm>) { preferences.edit().putString("films", gson.toJson(items)).apply() }
    private fun identity(value: String) = MessageDigest.getInstance("SHA-256").digest(value.toByteArray()).joinToString("") { "%02x".format(it) }
    private suspend fun connect(): String {
        repository.setDeviceToken(backend.getDeviceToken())
        return backend.getBackendUrl()
    }
    fun refresh(remote: Boolean) = viewModelScope.launch {
        if (busy.value) return@launch
        busy.value = true
        message.value = ""
        _films.value = withContext(Dispatchers.IO) { storageLock.withLock { localFilms() } }
        if (remote) runCatching { repository.deviceFilms(connect()) }.onSuccess { response ->
            _films.value = _films.value + response.items.map { it.copy(remote = true) }
        }.onFailure { message.value = "Bilgisayara ulaşılamadı. PC uygulamasını, Wi-Fi bağlantısını ve Profil bölümündeki eşleştirmeyi kontrol et." }
        busy.value = false
    }
    fun add(uri: Uri, folder: Boolean) = viewModelScope.launch {
        if (busy.value) return@launch
        busy.value = true
        message.value = ""
        runCatching {
            withContext(Dispatchers.IO) { storageLock.withLock {
                context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
                val found = mutableListOf<DeviceFilm>()
                if (folder) preferences.edit().putStringSet("folders", preferences.getStringSet("folders", emptySet()).orEmpty() + uri.toString()).apply()
                if (!folder) {
                    context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cursor ->
                        if (cursor.moveToFirst()) {
                            val title = cursor.getString(0) ?: "Film"
                            require(title.substringAfterLast('.', "").lowercase() in videoExtensions) { "Bir video dosyası seç." }
                            found.add(DeviceFilm(identity(uri.toString()), title, uri.toString(), cursor.getLong(1)))
                        }
                    }
                } else {
                    val queue = java.util.ArrayDeque<String>()
                    queue.add(DocumentsContract.getTreeDocumentId(uri))
                    var visited = 0
                    while (queue.isNotEmpty() && visited++ < 2000 && found.size < 5000) {
                        val children = DocumentsContract.buildChildDocumentsUriUsingTree(uri, queue.removeFirst())
                        context.contentResolver.query(children, arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_MIME_TYPE, DocumentsContract.Document.COLUMN_SIZE), null, null, null)?.use { cursor ->
                            while (cursor.moveToNext() && found.size < 5000) {
                                val id = cursor.getString(0)
                                val title = cursor.getString(1) ?: "Film"
                                if (cursor.getString(2) == DocumentsContract.Document.MIME_TYPE_DIR) queue.add(id)
                                else if (title.substringAfterLast('.', "").lowercase() in videoExtensions) {
                                    val document = DocumentsContract.buildDocumentUriUsingTree(uri, id).toString()
                                    found.add(DeviceFilm(identity(document), title, document, cursor.getLong(3)))
                                }
                            }
                        }
                    }
                }
                val old = localFilms().associateBy { it.id }
                val merged = old.toMutableMap()
                found.forEach { merged[it.id] = it.copy(positionMs = old[it.id]?.positionMs ?: 0, durationMs = old[it.id]?.durationMs ?: 0) }
                save(merged.values.toList())
                found.size
            } }
        }.onSuccess { message.value = "$it film eklendi. Klasördeki yeni filmler için aynı klasörü tekrar seçebilirsin." }
            .onFailure { message.value = it.message ?: "Dosya okunamadı; dosyayı yeniden seç." }
        _films.value = withContext(Dispatchers.IO) { localFilms() }
        busy.value = false
        if (!folder) _films.value.firstOrNull { it.uri == uri.toString() }?.let { play(it) }
    }
    fun rescanFolders() = viewModelScope.launch {
        val roots = preferences.getStringSet("folders", emptySet()).orEmpty().toList()
        if (roots.isEmpty()) message.value = "Önce bir film klasörü ekle."
        roots.forEach { add(Uri.parse(it), true).join() }
    }
    fun play(item: DeviceFilm) = viewModelScope.launch {
        if (busy.value) return@launch
        busy.value = true
        message.value = ""
        runCatching {
            if (item.remote) {
                val base = connect()
                val source = repository.playDeviceFilm(base, item.id)
                PlaybackMedia(source.title, "Bilgisayarımdaki film", repository.absoluteUrl(base, source.streamUrl)!!,
                    sessionId = source.nativeSessionId, mediaKey = "pc-file-${item.id}", resumePositionMs = source.positionMs,
                    durationMs = source.durationMs, authorizationToken = backend.getDeviceToken(),
                    audioTranscodeUrl = repository.absoluteUrl(base, "/api/real-debrid/transcode-audio/${source.nativeSessionId}"))
            } else {
                withContext(Dispatchers.IO) {
                    context.contentResolver.openFileDescriptor(Uri.parse(item.uri), "r")?.use { } ?: error("Dosya artık erişilebilir değil; tekrar seç.")
                }
                val finished = item.durationMs > 0 && item.positionMs >= item.durationMs * .95
                val subtitle = File(context.filesDir, "device-subtitles/${item.id}.vtt")
                PlaybackMedia(item.title, "Cihazımdaki film", item.uri, mediaKey = "device-file-${item.id}",
                    resumePositionMs = if (finished) 0 else item.positionMs, durationMs = item.durationMs,
                    subtitleTracks = if (subtitle.exists()) listOf(PlaybackSubtitleTrack("local", "Eklenen altyazı", "tr", Uri.fromFile(subtitle).toString())) else emptyList())
            }
        }.onSuccess { media ->
            selected = item
            _playback.value = media
            if (item.remote) viewModelScope.launch {
                val base = connect()
                val audio = runCatching { repository.embeddedAudioTracks(base, media.sessionId) }.getOrDefault(emptyList()).map {
                    PlaybackAudioTrack(it.id, it.streamIndex, it.label, it.language, it.codecName, it.channels, it.isDefault)
                }
                if (_playback.value?.streamUrl == media.streamUrl) _playback.value = _playback.value?.copy(audioTracks = audio)
                val subs = runCatching { repository.embeddedSubtitles(base, media.sessionId) }.getOrDefault(emptyList()).filter { it.supported }.map {
                    PlaybackSubtitleTrack(it.id, it.label, it.language, repository.absoluteUrl(base, "/api/real-debrid/subtitles/" + media.sessionId + "/" + it.streamIndex + ".vtt").orEmpty())
                }
                val saved = runCatching { repository.subtitleCatalog(base, SubtitleCatalogRequest(media.mediaKey, "movie", 0,
                    item.title, item.title, null, null, null, item.title, item.bytes, media.sessionId)) }.getOrDefault(emptyList()).map {
                    PlaybackSubtitleTrack(it.id, it.label, it.language, repository.absoluteUrl(base, it.url).orEmpty() + "?format=vtt")
                }
                if (_playback.value?.streamUrl == media.streamUrl) _playback.value = _playback.value?.copy(subtitleTracks = (_playback.value?.subtitleTracks.orEmpty() + saved + subs).distinctBy { it.id })
            }
        }
            .onFailure { message.value = it.message ?: "Film açılamadı." }
        busy.value = false
    }
    fun progress(position: Long, duration: Long) {
        val item = selected ?: return
        if (duration <= 0) return
        viewModelScope.launch {
            if (item.remote) runCatching { repository.deviceFilmProgress(connect(), item.id, DeviceFilmProgress(position, duration)) }
            else withContext(Dispatchers.IO) { storageLock.withLock {
                save(localFilms().map { if (it.id == item.id) it.copy(positionMs = position.coerceIn(0, duration), durationMs = duration) else it })
            } }
            _films.value = _films.value.map { if (it.id == item.id && it.remote == item.remote) it.copy(positionMs = position, durationMs = duration) else it }
        }
    }
    fun closePlayer() { _playback.value = null; refresh(false) }
    suspend fun segment(target: Long, audio: Int?, kind: String): SegmentPlaybackResponse {
        val media = _playback.value ?: return SegmentPlaybackResponse(error = "Film bulunamadı.")
        if (media.sessionId.isBlank()) return SegmentPlaybackResponse(error = "Yerel dosyada doğrudan sarma kullanılır.")
        return repository.segmentPlayback(connect(), media.sessionId, target / 1000.0, audio, kind)
    }
    fun stopSegment(id: String) { viewModelScope.launch { runCatching { repository.stopSegmentPlayback(connect(), id) } } }
    suspend fun subtitle(content: String, name: String): PlaybackSubtitleTrack {
        val item = selected ?: error("Film bulunamadı.")
        if (item.remote) {
            val media = _playback.value ?: error("Film bulunamadı.")
            val base = connect()
            val saved = repository.saveSubtitle(base, SubtitleCacheRequest(media.mediaKey, "movie", 0, item.title, item.title,
                null, null, null, sessionId = media.sessionId, content = content, label = name, language = "tr", extension = "." + name.substringAfterLast('.', "srt")))
            val track = PlaybackSubtitleTrack(saved.id, name, "tr", repository.absoluteUrl(base, saved.url).orEmpty() + "?format=vtt")
            if (_playback.value?.streamUrl == media.streamUrl) _playback.value = _playback.value?.copy(subtitleTracks = listOf(track) + _playback.value?.subtitleTracks.orEmpty().filter { it.id != track.id })
            return track
        }
        val file = File(context.filesDir, "device-subtitles/${item.id}.vtt")
        withContext(Dispatchers.IO) {
            file.parentFile?.mkdirs()
            val text = content.removePrefix("\uFEFF")
            val vtt = if (text.trimStart().startsWith("WEBVTT")) text else "WEBVTT\n\n" + text.replace(Regex("(\\d{2}:\\d{2}:\\d{2}),(\\d{3})"), "$1.$2")
            file.writeText(vtt)
        }
        val track = PlaybackSubtitleTrack("local", name, "tr", Uri.fromFile(file).toString())
        _playback.value = _playback.value?.copy(subtitleTracks = listOf(track))
        return track
    }
}

package com.salicinema.app.data

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import java.util.UUID

private val Context.backendDataStore by preferencesDataStore(name = "sali_backend")

class BackendStore(private val context: Context) {
    private val gson = Gson()
    private val backendUrlKey = stringPreferencesKey("backend_url")
    private val continueWatchingKey = stringPreferencesKey("continue_watching")
    private val watchedEpisodesKey = stringPreferencesKey("watched_episodes")
    private val recentSearchesKey = stringPreferencesKey("recent_searches")
    private val deviceTokenKey = stringPreferencesKey("device_token")
    private val deviceIdKey = stringPreferencesKey("device_id")
    private val deviceNameKey = stringPreferencesKey("device_name")
    private val watchlistEntriesKey = stringPreferencesKey("watchlist_entries")
    private val syncOutboxKey = stringPreferencesKey("sync_outbox")
    private val syncRevisionKey = longPreferencesKey("sync_revision")

    val backendUrl: Flow<String> = context.backendDataStore.data.map { preferences ->
        normalize(preferences[backendUrlKey] ?: DEFAULT_BACKEND_URL)
    }

    val continueWatching: Flow<List<ContinueWatchingItem>> = context.backendDataStore.data.map { preferences ->
        decodeContinueWatching(preferences[continueWatchingKey])
    }

    val watchedEpisodes: Flow<List<WatchedEpisode>> = context.backendDataStore.data.map { preferences ->
        decodeWatchedEpisodes(preferences[watchedEpisodesKey])
    }

    val recentSearches: Flow<List<String>> = context.backendDataStore.data.map { preferences ->
        decodeRecentSearches(preferences[recentSearchesKey])
    }

    val deviceToken: Flow<String> = context.backendDataStore.data.map { preferences ->
        preferences[deviceTokenKey].orEmpty()
    }

    val deviceName: Flow<String> = context.backendDataStore.data.map { preferences ->
        preferences[deviceNameKey].orEmpty()
    }

    val watchlistEntries: Flow<List<WatchlistEntry>> = context.backendDataStore.data.map { preferences ->
        decodeWatchlistEntries(preferences[watchlistEntriesKey]).filter { it.added }
    }

    suspend fun setBackendUrl(value: String) {
        context.backendDataStore.edit { preferences ->
            preferences[backendUrlKey] = normalize(value)
        }
    }

    suspend fun getBackendUrl(): String {
        val preferences = context.backendDataStore.data.first()
        return normalize(preferences[backendUrlKey] ?: DEFAULT_BACKEND_URL)
    }

    suspend fun getDeviceToken(): String = context.backendDataStore.data.first()[deviceTokenKey].orEmpty()
    suspend fun getDeviceName(): String = context.backendDataStore.data.first()[deviceNameKey].orEmpty()

    suspend fun getOrCreateDeviceId(): String {
        val existing = context.backendDataStore.data.first()[deviceIdKey].orEmpty()
        if (existing.isNotBlank()) return existing
        val created = UUID.randomUUID().toString()
        context.backendDataStore.edit { it[deviceIdKey] = created }
        return created
    }

    suspend fun savePairing(token: String, name: String) {
        context.backendDataStore.edit { preferences ->
            preferences[deviceTokenKey] = token.trim()
            preferences[deviceNameKey] = name.trim()
        }
    }

    suspend fun clearPairing() {
        context.backendDataStore.edit { preferences ->
            preferences.remove(deviceTokenKey)
            preferences.remove(deviceNameKey)
        }
    }

    suspend fun getContinueWatching(mediaKey: String): ContinueWatchingItem? {
        val preferences = context.backendDataStore.data.first()
        return decodeContinueWatching(preferences[continueWatchingKey]).firstOrNull { it.mediaKey == mediaKey }
    }

    suspend fun upsertContinueWatching(item: ContinueWatchingItem) {
        context.backendDataStore.edit { preferences ->
            val items = decodeContinueWatching(preferences[continueWatchingKey])
                .filterNot { it.mediaKey == item.mediaKey }
                .toMutableList()
                .apply { add(item) }
                .sortedByDescending { it.updatedAt }
                .take(30)
            preferences[continueWatchingKey] = gson.toJson(items)
        }
    }

    suspend fun removeContinueWatching(mediaKey: String) {
        context.backendDataStore.edit { preferences ->
            val items = decodeContinueWatching(preferences[continueWatchingKey])
                .filterNot { it.mediaKey == mediaKey }
            preferences[continueWatchingKey] = gson.toJson(items)
        }
    }

    suspend fun upsertWatchlist(entry: WatchlistEntry) {
        context.backendDataStore.edit { preferences ->
            val items = decodeWatchlistEntries(preferences[watchlistEntriesKey])
                .filterNot { it.mediaId == entry.mediaId }
                .toMutableList()
                .apply { add(entry) }
                .sortedByDescending { it.updatedAt }
                .take(5000)
            preferences[watchlistEntriesKey] = gson.toJson(items)
        }
    }

    suspend fun enqueueSyncPatch(patch: SharedStatePatch) {
        if (patch.isEmpty()) return
        val clientId = getOrCreateDeviceId()
        context.backendDataStore.edit { preferences ->
            val operations = decodeSyncOperations(preferences[syncOutboxKey], clientId).toMutableList()
            operations += SharedSyncOperation(
                operationId = UUID.randomUUID().toString(),
                clientId = clientId,
                baseRevision = preferences[syncRevisionKey] ?: 0L,
                createdAt = System.currentTimeMillis(),
                patch = patch
            )
            val durableOperations = if (operations.size > MAX_SYNC_OPERATIONS) {
                listOf(
                    SharedSyncOperation(
                        operationId = UUID.randomUUID().toString(),
                        clientId = clientId,
                        baseRevision = preferences[syncRevisionKey] ?: 0L,
                        createdAt = System.currentTimeMillis(),
                        patch = mergeSharedStatePatches(*operations.map { it.patch }.toTypedArray())
                    )
                )
            } else operations
            preferences[syncOutboxKey] = gson.toJson(durableOperations)
        }
    }

    suspend fun nextSyncOperationForAttempt(): SharedSyncOperation? {
        val clientId = getOrCreateDeviceId()
        var next: SharedSyncOperation? = null
        context.backendDataStore.edit { preferences ->
            val operations = decodeSyncOperations(preferences[syncOutboxKey], clientId).toMutableList()
            if (operations.isEmpty()) return@edit
            next = operations.first().copy(attempts = operations.first().attempts + 1)
            operations[0] = next!!
            preferences[syncOutboxKey] = gson.toJson(operations)
        }
        return next
    }

    suspend fun getPendingSyncPatch(): SharedStatePatch {
        val preferences = context.backendDataStore.data.first()
        val clientId = getOrCreateDeviceId()
        return mergeSharedStatePatches(
            *decodeSyncOperations(preferences[syncOutboxKey], clientId)
                .map { it.patch }
                .toTypedArray()
        )
    }

    suspend fun acknowledgeSyncOperation(operationId: String, serverRevision: Long) {
        context.backendDataStore.edit { preferences ->
            val clientId = preferences[deviceIdKey].orEmpty()
            val remaining = decodeSyncOperations(preferences[syncOutboxKey], clientId)
                .filterNot { it.operationId == operationId }
            preferences[syncOutboxKey] = gson.toJson(remaining)
            preferences[syncRevisionKey] = maxOf(preferences[syncRevisionKey] ?: 0L, serverRevision)
        }
    }

    suspend fun replaceSyncedState(state: SharedStateResponse) {
        context.backendDataStore.edit { preferences ->
            val clientId = preferences[deviceIdKey].orEmpty()
            val pending = mergeSharedStatePatches(
                *decodeSyncOperations(preferences[syncOutboxKey], clientId)
                    .map { it.patch }
                    .toTypedArray()
            )
            val localContinue = decodeContinueWatching(preferences[continueWatchingKey])
            val mergedContinue = mergeSharedStatePatches(
                SharedStatePatch(continueWatching = localContinue),
                SharedStatePatch(continueWatching = state.continueWatching),
                SharedStatePatch(continueWatching = pending.continueWatching)
            ).continueWatching
            preferences[continueWatchingKey] = gson.toJson(
                mergedContinue.filterNot { it.removed }.sortedByDescending { it.updatedAt }.take(30)
            )
            val localWatched = decodeWatchedEpisodes(preferences[watchedEpisodesKey]).map {
                SharedWatchedEntry(
                    mediaKey = it.mediaKey,
                    watched = true,
                    tmdbId = it.tmdbId,
                    seasonNumber = it.seasonNumber,
                    episodeNumber = it.episodeNumber,
                    updatedAt = it.watchedAt
                )
            }
            val mergedWatched = mergeSharedStatePatches(
                SharedStatePatch(watchedEntries = localWatched),
                SharedStatePatch(watchedEntries = state.watchedEntries),
                SharedStatePatch(watchedEntries = pending.watchedEntries)
            ).watchedEntries
            preferences[watchedEpisodesKey] = gson.toJson(
                mergedWatched
                    .filter { it.watched && it.seasonNumber != null && it.episodeNumber != null }
                    .map {
                        WatchedEpisode(
                            mediaKey = it.mediaKey,
                            tmdbId = it.tmdbId,
                            seasonNumber = it.seasonNumber ?: 0,
                            episodeNumber = it.episodeNumber ?: 0,
                            watchedAt = it.updatedAt
                        )
                    }
                    .sortedByDescending { it.watchedAt }
                    .take(1000)
            )
            val localWatchlist = decodeWatchlistEntries(preferences[watchlistEntriesKey])
            val mergedWatchlist = mergeSharedStatePatches(
                SharedStatePatch(watchlistEntries = localWatchlist),
                SharedStatePatch(watchlistEntries = state.watchlistEntries),
                SharedStatePatch(watchlistEntries = pending.watchlistEntries)
            ).watchlistEntries
            preferences[watchlistEntriesKey] = gson.toJson(
                mergedWatchlist.sortedByDescending { it.updatedAt }.take(5000)
            )
            preferences[syncRevisionKey] = maxOf(preferences[syncRevisionKey] ?: 0L, state.revision)
        }
    }

    suspend fun markEpisodeWatched(item: WatchedEpisode) {
        context.backendDataStore.edit { preferences ->
            val items = decodeWatchedEpisodes(preferences[watchedEpisodesKey])
                .filterNot { it.mediaKey == item.mediaKey }
                .toMutableList()
                .apply { add(item) }
                .sortedByDescending { it.watchedAt }
                .take(1000)
            preferences[watchedEpisodesKey] = gson.toJson(items)
        }
    }

    suspend fun addRecentSearch(query: String) {
        val normalized = query.trim()
        if (normalized.length < 2) return
        context.backendDataStore.edit { preferences ->
            val items = decodeRecentSearches(preferences[recentSearchesKey])
                .filterNot { it.equals(normalized, ignoreCase = true) }
                .toMutableList()
                .apply { add(0, normalized) }
                .take(8)
            preferences[recentSearchesKey] = gson.toJson(items)
        }
    }

    suspend fun clearRecentSearches() {
        context.backendDataStore.edit { preferences ->
            preferences[recentSearchesKey] = gson.toJson(emptyList<String>())
        }
    }

    private fun decodeContinueWatching(raw: String?): List<ContinueWatchingItem> {
        if (raw.isNullOrBlank()) return emptyList()
        val type = object : TypeToken<List<ContinueWatchingItem>>() {}.type
        return runCatching { gson.fromJson<List<ContinueWatchingItem>>(raw, type) }
            .getOrNull()
            .orEmpty()
            .sortedByDescending { it.updatedAt }
    }

    private fun decodeWatchedEpisodes(raw: String?): List<WatchedEpisode> {
        if (raw.isNullOrBlank()) return emptyList()
        val type = object : TypeToken<List<WatchedEpisode>>() {}.type
        return runCatching { gson.fromJson<List<WatchedEpisode>>(raw, type) }
            .getOrNull()
            .orEmpty()
            .sortedByDescending { it.watchedAt }
    }

    private fun decodeRecentSearches(raw: String?): List<String> {
        if (raw.isNullOrBlank()) return emptyList()
        val type = object : TypeToken<List<String>>() {}.type
        return runCatching { gson.fromJson<List<String>>(raw, type) }
            .getOrNull()
            .orEmpty()
            .map(String::trim)
            .filter(String::isNotBlank)
            .distinctBy(String::lowercase)
            .take(8)
    }

    private fun decodeWatchlistEntries(raw: String?): List<WatchlistEntry> {
        if (raw.isNullOrBlank()) return emptyList()
        val type = object : TypeToken<List<WatchlistEntry>>() {}.type
        return runCatching { gson.fromJson<List<WatchlistEntry>>(raw, type) }
            .getOrNull()
            .orEmpty()
            .sortedByDescending { it.updatedAt }
    }

    private fun decodeSyncOperations(raw: String?, clientId: String): List<SharedSyncOperation> {
        if (raw.isNullOrBlank()) return emptyList()
        val listType = object : TypeToken<List<SharedSyncOperation>>() {}.type
        val operations = runCatching {
            gson.fromJson<List<SharedSyncOperation>>(raw, listType)
        }.getOrNull()
        if (operations != null) return operations.filter { it.operationId.isNotBlank() }

        // Upgrade the v1 aggregate patch without losing offline writes.
        val legacyPatch = runCatching { gson.fromJson(raw, SharedStatePatch::class.java) }
            .getOrNull()
            ?: return emptyList()
        if (legacyPatch.isEmpty()) return emptyList()
        return listOf(
            SharedSyncOperation(
                operationId = UUID.randomUUID().toString(),
                clientId = clientId,
                baseRevision = 0L,
                createdAt = System.currentTimeMillis(),
                patch = legacyPatch
            )
        )
    }

    private fun SharedStatePatch.isEmpty(): Boolean =
        watchlistEntries.isEmpty() && watchedEntries.isEmpty() &&
            resumePoints.isEmpty() && continueWatching.isEmpty()

    private fun normalize(value: String): String {
        val trimmed = value.trim().ifBlank { DEFAULT_BACKEND_URL }
        val withScheme = if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) trimmed else "http://$trimmed"
        // Port 3001 was the old standalone process. Migrate existing phone
        // settings to the desktop's unified backend automatically.
        val unified = withScheme.replace(Regex(":3001(?=/|$)"), ":3210")
        return unified.trimEnd('/') + "/"
    }

    companion object {
        const val DEFAULT_BACKEND_URL = "http://10.0.2.2:3210/"
        private const val MAX_SYNC_OPERATIONS = 500
    }
}

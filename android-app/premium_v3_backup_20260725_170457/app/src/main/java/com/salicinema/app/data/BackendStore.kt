package com.salicinema.app.data

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

private val Context.backendDataStore by preferencesDataStore(name = "sali_backend")

class BackendStore(private val context: Context) {
    private val gson = Gson()
    private val backendUrlKey = stringPreferencesKey("backend_url")
    private val continueWatchingKey = stringPreferencesKey("continue_watching")

    val backendUrl: Flow<String> = context.backendDataStore.data.map { preferences ->
        normalize(preferences[backendUrlKey] ?: DEFAULT_BACKEND_URL)
    }

    val continueWatching: Flow<List<ContinueWatchingItem>> = context.backendDataStore.data.map { preferences ->
        decodeContinueWatching(preferences[continueWatchingKey])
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
                .take(20)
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

    private fun decodeContinueWatching(raw: String?): List<ContinueWatchingItem> {
        if (raw.isNullOrBlank()) return emptyList()
        val type = object : TypeToken<List<ContinueWatchingItem>>() {}.type
        return runCatching { gson.fromJson<List<ContinueWatchingItem>>(raw, type) }
            .getOrNull()
            .orEmpty()
            .sortedByDescending { it.updatedAt }
    }

    private fun normalize(value: String): String {
        val trimmed = value.trim().ifBlank { DEFAULT_BACKEND_URL }
        val withScheme = if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) trimmed else "http://$trimmed"
        return withScheme.trimEnd('/') + "/"
    }

    companion object {
        const val DEFAULT_BACKEND_URL = "http://10.0.2.2:3001/"
    }
}

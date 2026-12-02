package com.salicinema.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SyncMergePolicyTest {
    @Test
    fun newestOfflineWriteWinsOverOlderServerValue() {
        val merged = mergeSharedStatePatches(
            SharedStatePatch(watchlistEntries = listOf(WatchlistEntry("movie-1", true, 10))),
            SharedStatePatch(watchlistEntries = listOf(WatchlistEntry("movie-1", false, 20)))
        )

        assertEquals(1, merged.watchlistEntries.size)
        assertFalse(merged.watchlistEntries.single().added)
        assertEquals(20, merged.watchlistEntries.single().updatedAt)
    }

    @Test
    fun acknowledgementDoesNotDeleteNewerWriteCreatedDuringRequest() {
        val current = SharedStatePatch(
            continueWatching = listOf(
                ContinueWatchingItem("show-1", 1, "tv", "Show", progressMs = 30_000, updatedAt = 30)
            )
        )
        val sent = SharedStatePatch(
            continueWatching = listOf(
                ContinueWatchingItem("show-1", 1, "tv", "Show", progressMs = 20_000, updatedAt = 20)
            )
        )

        val remaining = acknowledgeSharedStatePatch(current, sent)
        assertTrue(remaining.continueWatching.isNotEmpty())
        assertEquals(30_000, remaining.continueWatching.single().progressMs)
    }
}

package com.salicinema.app.data

internal fun mergeSharedStatePatches(vararg patches: SharedStatePatch): SharedStatePatch = SharedStatePatch(
    watchlistEntries = patches.flatMap { it.watchlistEntries }
        .newestBy({ it.mediaId }, { it.updatedAt }),
    watchedEntries = patches.flatMap { it.watchedEntries }
        .newestBy({ it.syncIdentity() }, { it.updatedAt }),
    resumePoints = patches.flatMap { it.resumePoints }
        .newestBy({ "${it.tmdbId}:${it.season}:${it.episode}" }, { it.updatedAt }),
    continueWatching = patches.flatMap { it.continueWatching }
        .newestBy({ it.mediaKey }, { it.updatedAt })
)

internal fun acknowledgeSharedStatePatch(
    current: SharedStatePatch,
    acknowledged: SharedStatePatch
): SharedStatePatch {
    val watchlistAck = acknowledged.watchlistEntries.associate { it.mediaId to it.updatedAt }
    val watchedAck = acknowledged.watchedEntries.associate { it.syncIdentity() to it.updatedAt }
    val resumeAck = acknowledged.resumePoints.associate {
        "${it.tmdbId}:${it.season}:${it.episode}" to it.updatedAt
    }
    val continueAck = acknowledged.continueWatching.associate { it.mediaKey to it.updatedAt }
    return SharedStatePatch(
        watchlistEntries = current.watchlistEntries.filter {
            it.updatedAt > (watchlistAck[it.mediaId] ?: Long.MIN_VALUE)
        },
        watchedEntries = current.watchedEntries.filter {
            it.updatedAt > (watchedAck[it.syncIdentity()] ?: Long.MIN_VALUE)
        },
        resumePoints = current.resumePoints.filter {
            it.updatedAt > (resumeAck["${it.tmdbId}:${it.season}:${it.episode}"] ?: Long.MIN_VALUE)
        },
        continueWatching = current.continueWatching.filter {
            it.updatedAt > (continueAck[it.mediaKey] ?: Long.MIN_VALUE)
        }
    )
}

private fun SharedWatchedEntry.syncIdentity(): String =
    if (tmdbId > 0 && seasonNumber != null && episodeNumber != null) {
        "$tmdbId:$seasonNumber:$episodeNumber"
    } else mediaKey

private fun <T, K> List<T>.newestBy(key: (T) -> K, timestamp: (T) -> Long): List<T> =
    groupBy(key).values.mapNotNull { values ->
        values.reduceOrNull { current, candidate ->
            if (timestamp(candidate) >= timestamp(current)) candidate else current
        }
    }

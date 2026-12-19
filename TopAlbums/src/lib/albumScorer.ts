// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import type {
  AlbumTrackStatus,
  ArtistLikedTrackEntry,
  ArtistSortMode,
  FilterAndSortOptions,
  RankedArtist,
  RawLibraryDataset,
  ScoredAlbum,
  ScoringWeights,
  SpotifyAlbumSimple,
  SpotifySavedTrackItem,
  TopTrackTimeRange,
  UserTopTrackEntry,
} from '../types/spotify'

export const DEFAULT_WEIGHTS: ScoringWeights = {
  proportionWeight: 55,
  volumeWeight: 25,
  topTracksWeight: 15,
  recencyWeight: 5,
}

const EDITION_SUFFIX_PATTERNS: RegExp[] = [
  /\s*\((?:[^)]*\b(?:deluxe|remaster(?:ed)?|expanded|anniversary|bonus|special|collector|platinum|super deluxe|edition|version|reissue|complete|radio\s+edit|original\s+mix)\b[^)]*)\)/gi,
  /\s*\[(?:[^\]]*\b(?:deluxe|remaster(?:ed)?|expanded|anniversary|bonus|special|collector|platinum|super deluxe|edition|version|reissue|complete|radio\s+edit|original\s+mix)\b[^\]]*)\]/gi,
  /\s*-\s*(?:\d{4}\s+)?(?:deluxe|remaster(?:ed)?|expanded|anniversary|bonus\s+track|special|radio\s+edit|single\s+version|album\s+version|original\s+mix)\b.*$/gi,
]

export function normalizeAlbumTitle(title: string): string {
  let cleaned = title.trim()
  for (const pattern of EDITION_SUFFIX_PATTERNS) {
    cleaned = cleaned.replace(pattern, '')
  }
  return cleaned.replace(/\s+/g, ' ').trim()
}

export function normalizeTrackTitle(title: string): string {
  let cleaned = title.toLowerCase().trim()
  for (const pattern of EDITION_SUFFIX_PATTERNS) {
    cleaned = cleaned.replace(pattern, '')
  }
  cleaned = cleaned
    .replace(/\s*\((?:feat\.?|ft\.?|with)\s+[^)]+\)/gi, '')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned || title.toLowerCase().trim()
}

export function getCanonicalAlbumKey(
  album: SpotifyAlbumSimple,
  deduplicateEditions: boolean,
): string {
  if (!deduplicateEditions) {
    return album.id
  }
  const primaryArtist = (album.artists[0]?.name || 'unknown')
    .toLowerCase()
    .trim()
  const normAlbum = normalizeAlbumTitle(album.name).toLowerCase()
  return `${primaryArtist}::${normAlbum}`
}

interface LikedTrackRecord {
  trackId: string
  name: string
  normalizedName: string
  trackNumber: number
  discNumber: number
  durationMs: number
  popularity: number
  addedAt: string
  spotifyUrl?: string
  sourceAlbumId: string
  topTrackInfo?: UserTopTrackEntry
}

interface AlbumBucket {
  key: string
  albumsByEdition: Map<string, SpotifyAlbumSimple>
  editionLikedCounts: Map<string, number>
  likedTracksByNormName: Map<string, LikedTrackRecord>
}

const CANONICAL_RANGES: TopTrackTimeRange[] = [
  'short_term',
  'medium_term',
  'long_term',
]

function mergeTopTrackEntries(
  a: UserTopTrackEntry,
  b: UserTopTrackEntry,
): UserTopTrackEntry {
  const rankByRange: Partial<Record<TopTrackTimeRange, number>> = {
    ...a.rankByRange,
  }
  for (const r of a.ranges) {
    if (rankByRange[r] === undefined) {
      rankByRange[r] = a.bestRank
    }
  }
  for (const r of b.ranges) {
    const bRank = b.rankByRange?.[r] ?? b.bestRank
    const prev = rankByRange[r]
    rankByRange[r] = prev === undefined ? bRank : Math.min(prev, bRank)
  }
  const mergedRanges = CANONICAL_RANGES.filter(
    (r) => a.ranges.includes(r) || b.ranges.includes(r),
  )
  const bestRank = Math.min(a.bestRank, b.bestRank)
  const baseBoost = (51 - bestRank) / 50
  const scoreBoost = Math.min(
    1,
    Math.max(a.scoreBoost, b.scoreBoost, baseBoost) +
      0.12 * Math.max(0, mergedRanges.length - 1),
  )
  return {
    trackId: a.trackId,
    normalizedTitle: a.normalizedTitle,
    primaryArtistName: a.primaryArtistName,
    bestRank,
    ranges: mergedRanges,
    rankByRange,
    scoreBoost,
  }
}

function findTopTrackMatch(
  trackId: string,
  normalizedName: string,
  primaryArtist: string,
  topTracksMap: Record<string, UserTopTrackEntry>,
): UserTopTrackEntry | undefined {
  let result: UserTopTrackEntry | undefined = topTracksMap[trackId]
  const artistLower = primaryArtist.toLowerCase()
  for (const entry of Object.values(topTracksMap)) {
    if (
      entry.normalizedTitle === normalizedName &&
      entry.primaryArtistName === artistLower
    ) {
      result = result ? mergeTopTrackEntries(result, entry) : entry
    }
  }
  return result
}

function mergeLikedTrackRecords(
  existing: LikedTrackRecord,
  incoming: LikedTrackRecord,
): LikedTrackRecord {
  const mergedTop =
    existing.topTrackInfo && incoming.topTrackInfo
      ? mergeTopTrackEntries(existing.topTrackInfo, incoming.topTrackInfo)
      : existing.topTrackInfo || incoming.topTrackInfo

  return {
    ...existing,
    popularity: Math.max(existing.popularity, incoming.popularity),
    addedAt:
      incoming.addedAt > existing.addedAt ? incoming.addedAt : existing.addedAt,
    topTrackInfo: mergedTop,
  }
}

export function scoreAndFilterAlbums(
  dataset: RawLibraryDataset,
  options: FilterAndSortOptions,
): ScoredAlbum[] {
  const { savedTracks, topTracksMap, hydratedAlbumsMap } = dataset
  const {
    rankingMode,
    customWeights,
    minTotalTracks,
    minLikedTracks,
    fullAlbumsOnly,
    deduplicateEditions,
    searchQuery,
  } = options

  const buckets = new Map<string, AlbumBucket>()

  // Global Liked Track cross-examination maps so songs liked as standalone Singles/EPs
  // (e.g. "Savana", "Ease My Mind", "Psycho") are recognized as Liked inside their full album ("Chemistry").
  const globalLikedByTrackId = new Map<string, LikedTrackRecord>()
  const globalLikedByArtistIdAndNormName = new Map<string, LikedTrackRecord>()
  const globalLikedByArtistNameAndNormName = new Map<string, LikedTrackRecord>()

  // Determine earliest and latest timestamps across library for recency normalization
  let minTimestamp = Infinity
  let maxTimestamp = -Infinity
  for (const item of savedTracks) {
    const ts = Date.parse(item.added_at)
    if (!Number.isNaN(ts)) {
      if (ts < minTimestamp) minTimestamp = ts
      if (ts > maxTimestamp) maxTimestamp = ts
    }
  }
  if (!Number.isFinite(minTimestamp) || maxTimestamp <= minTimestamp) {
    minTimestamp = Date.now() - 365 * 24 * 3600 * 1000
    maxTimestamp = Date.now()
  }

  for (const item of savedTracks) {
    const album = item.track?.album
    if (!album || !album.id) continue

    const key = getCanonicalAlbumKey(album, deduplicateEditions)
    let bucket = buckets.get(key)
    if (!bucket) {
      bucket = {
        key,
        albumsByEdition: new Map(),
        editionLikedCounts: new Map(),
        likedTracksByNormName: new Map(),
      }
      buckets.set(key, bucket)
    }

    bucket.albumsByEdition.set(album.id, album)
    bucket.editionLikedCounts.set(
      album.id,
      (bucket.editionLikedCounts.get(album.id) || 0) + 1,
    )

    const normTrack = normalizeTrackTitle(item.track.name)
    const dedupTrackKey = deduplicateEditions ? normTrack : item.track.id
    const primaryArtist =
      item.track.artists[0]?.name || album.artists[0]?.name || ''

    const topMatch = findTopTrackMatch(
      item.track.id,
      normTrack,
      primaryArtist,
      topTracksMap,
    )

    const record: LikedTrackRecord = {
      trackId: item.track.id,
      name: item.track.name,
      normalizedName: normTrack,
      trackNumber: item.track.track_number,
      discNumber: item.track.disc_number || 1,
      durationMs: item.track.duration_ms,
      popularity: item.track.popularity ?? 50,
      addedAt: item.added_at,
      spotifyUrl: item.track.external_urls?.spotify,
      sourceAlbumId: album.id,
      topTrackInfo: topMatch,
    }

    const existingTrack = bucket.likedTracksByNormName.get(dedupTrackKey)
    if (!existingTrack) {
      bucket.likedTracksByNormName.set(dedupTrackKey, record)
    } else {
      bucket.likedTracksByNormName.set(
        dedupTrackKey,
        mergeLikedTrackRecords(existingTrack, record),
      )
    }

    // Index in global cross-examination maps by track ID and all credited artist IDs/names + normalized track title
    const prevById = globalLikedByTrackId.get(record.trackId)
    globalLikedByTrackId.set(
      record.trackId,
      prevById ? mergeLikedTrackRecords(prevById, record) : record,
    )

    const allCreditedArtists = [
      ...(item.track.artists || []),
      ...(album.artists || []),
    ]
    for (const artist of allCreditedArtists) {
      if (artist?.id) {
        const artistIdKey = `${artist.id}::${normTrack}`
        const prevByArtistId =
          globalLikedByArtistIdAndNormName.get(artistIdKey)
        globalLikedByArtistIdAndNormName.set(
          artistIdKey,
          prevByArtistId
            ? mergeLikedTrackRecords(prevByArtistId, record)
            : record,
        )
      }
      if (artist?.name) {
        const artistNameKey = `${artist.name.toLowerCase().trim()}::${normTrack}`
        const prevByArtistName =
          globalLikedByArtistNameAndNormName.get(artistNameKey)
        globalLikedByArtistNameAndNormName.set(
          artistNameKey,
          prevByArtistName
            ? mergeLikedTrackRecords(prevByArtistName, record)
            : record,
        )
      }
    }
  }

  // Also ensure any hydrated album in hydratedAlbumsMap is represented in buckets even if all its liked songs were saved from single releases
  for (const hydratedAlbum of Object.values(hydratedAlbumsMap)) {
    if (!hydratedAlbum || !hydratedAlbum.id) continue
    const key = getCanonicalAlbumKey(hydratedAlbum, deduplicateEditions)
    let bucket = buckets.get(key)
    if (!bucket) {
      bucket = {
        key,
        albumsByEdition: new Map([[hydratedAlbum.id, hydratedAlbum]]),
        editionLikedCounts: new Map(),
        likedTracksByNormName: new Map(),
      }
      buckets.set(key, bucket)
    } else if (!bucket.albumsByEdition.has(hydratedAlbum.id)) {
      bucket.albumsByEdition.set(hydratedAlbum.id, hydratedAlbum)
    }
  }

  const activeWeights: ScoringWeights =
    rankingMode === 'custom' ? customWeights : DEFAULT_WEIGHTS
  const totalWeightSum = Math.max(
    1,
    activeWeights.proportionWeight +
      activeWeights.volumeWeight +
      activeWeights.topTracksWeight +
      activeWeights.recencyWeight,
  )

  const results: ScoredAlbum[] = []

  for (const bucket of buckets.values()) {
    // Pick the representative edition:
    // If deduplicating and a standard/base edition exists that is hydrated or has the cleanest name, prefer the edition with the most liked tracks (or shortest/canonical title on tie).
    const editions = Array.from(bucket.albumsByEdition.values())
    editions.sort((a, b) => {
      const aHydrated = hydratedAlbumsMap[a.id] ? 1 : 0
      const bHydrated = hydratedAlbumsMap[b.id] ? 1 : 0
      if (aHydrated !== bHydrated) return bHydrated - aHydrated
      const countA = bucket.editionLikedCounts.get(a.id) || 0
      const countB = bucket.editionLikedCounts.get(b.id) || 0
      if (countA !== countB) return countB - countA
      return a.name.length - b.name.length
    })

    const primaryAlbum = editions[0]
    if (!primaryAlbum) continue

    if (fullAlbumsOnly && primaryAlbum.album_type !== 'album') {
      continue
    }

    const canonicalName = normalizeAlbumTitle(primaryAlbum.name)
    const displayName =
      deduplicateEditions && editions.length > 1
        ? canonicalName
        : primaryAlbum.name

    const primaryArtist = primaryAlbum.artists[0]?.name || 'Unknown Artist'
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim()
      const matchesTitle =
        displayName.toLowerCase().includes(q) ||
        primaryAlbum.name.toLowerCase().includes(q)
      const matchesArtist = primaryAlbum.artists.some((a) =>
        a.name.toLowerCase().includes(q),
      )
      if (!matchesTitle && !matchesArtist) {
        continue
      }
    }

    const bucketLikedRecords = Array.from(bucket.likedTracksByNormName.values())
    const effectiveLikedRecordsMap = new Map<string, LikedTrackRecord>()
    for (const rec of bucketLikedRecords) {
      effectiveLikedRecordsMap.set(rec.normalizedName || rec.trackId, rec)
    }

    const hydrated =
      hydratedAlbumsMap[primaryAlbum.id] ||
      editions.map((e) => hydratedAlbumsMap[e.id]).find(Boolean)

    let totalTracks = hydrated
      ? hydrated.tracks.items.length || hydrated.total_tracks
      : primaryAlbum.total_tracks

    // Build complete tracklist (liked + unliked tracks if hydrated) and cross-examine against global liked songs
    const tracks: AlbumTrackStatus[] = []
    let isTracklistComplete = false

    if (hydrated && hydrated.tracks?.items?.length > 0) {
      isTracklistComplete = true
      const unmatchedLiked = new Map(
        bucketLikedRecords.map((r) => [r.normalizedName, r]),
      )
      const byIdLiked = new Map(bucketLikedRecords.map((r) => [r.trackId, r]))

      for (const albumTrack of hydrated.tracks.items) {
        const normName = normalizeTrackTitle(albumTrack.name)
        let matched =
          byIdLiked.get(albumTrack.id) || unmatchedLiked.get(normName)

        if (matched) {
          unmatchedLiked.delete(matched.normalizedName)
          byIdLiked.delete(matched.trackId)
        } else {
          // Cross-examine against global Liked Songs (e.g. tracks liked as standalone Singles/EPs by the same artist)
          matched = globalLikedByTrackId.get(albumTrack.id)
          if (!matched) {
            const candidateArtists = [
              ...(albumTrack.artists || []),
              ...(hydrated.artists || []),
              ...(primaryAlbum.artists || []),
            ]
            for (const artist of candidateArtists) {
              if (artist?.id) {
                const byArtistId = globalLikedByArtistIdAndNormName.get(
                  `${artist.id}::${normName}`,
                )
                if (byArtistId) {
                  matched = byArtistId
                  break
                }
              }
              if (artist?.name) {
                const byArtistName = globalLikedByArtistNameAndNormName.get(
                  `${artist.name.toLowerCase().trim()}::${normName}`,
                )
                if (byArtistName) {
                  matched = byArtistName
                  break
                }
              }
            }
          }

          if (matched) {
            const effKey = matched.normalizedName || matched.trackId
            const existingEff = effectiveLikedRecordsMap.get(effKey)
            effectiveLikedRecordsMap.set(
              effKey,
              existingEff
                ? mergeLikedTrackRecords(existingEff, matched)
                : matched,
            )
          }
        }

        const topMatch =
          matched?.topTrackInfo ||
          findTopTrackMatch(
            albumTrack.id,
            normName,
            primaryArtist,
            topTracksMap,
          )

        tracks.push({
          id: albumTrack.id,
          name: albumTrack.name,
          trackNumber: albumTrack.track_number,
          discNumber: albumTrack.disc_number || 1,
          durationMs: albumTrack.duration_ms,
          spotifyUrl: albumTrack.external_urls?.spotify,
          isLiked: Boolean(matched),
          addedAt: matched?.addedAt,
          popularity: matched?.popularity,
          topTrackInfo: topMatch,
        })
      }

      // If deduplicated deluxe tracks exist that weren't on the standard edition, append them as bonus liked tracks
      for (const extra of unmatchedLiked.values()) {
        tracks.push({
          id: extra.trackId,
          name: `${extra.name} (Bonus)`,
          trackNumber: tracks.length + 1,
          discNumber: extra.discNumber,
          durationMs: extra.durationMs,
          spotifyUrl: extra.spotifyUrl,
          isLiked: true,
          addedAt: extra.addedAt,
          popularity: extra.popularity,
          topTrackInfo: extra.topTrackInfo,
        })
      }

      totalTracks = Math.max(totalTracks, tracks.length)
    } else {
      // Fallback: only liked tracks are known locally
      const sortedLiked = [...bucketLikedRecords].sort(
        (a, b) =>
          a.discNumber - b.discNumber || a.trackNumber - b.trackNumber,
      )
      for (const rec of sortedLiked) {
        tracks.push({
          id: rec.trackId,
          name: rec.name,
          trackNumber: rec.trackNumber,
          discNumber: rec.discNumber,
          durationMs: rec.durationMs,
          spotifyUrl: rec.spotifyUrl,
          isLiked: true,
          addedAt: rec.addedAt,
          popularity: rec.popularity,
          topTrackInfo: rec.topTrackInfo,
        })
      }
    }

    const likedRecords = Array.from(effectiveLikedRecordsMap.values())
    const effectiveLikedCount =
      tracks.filter((t) => t.isLiked).length || likedRecords.length

    if (totalTracks < effectiveLikedCount) {
      totalTracks = effectiveLikedCount
    }

    // Apply track count filters AFTER cross-examining hydrated tracklists against global liked singles
    if (totalTracks < minTotalTracks) {
      continue
    }
    if (effectiveLikedCount < minLikedTracks) {
      continue
    }

    const proportionLiked =
      totalTracks > 0 ? Math.min(1, effectiveLikedCount / totalTracks) : 0

    // Bayesian-smoothed proportion: pulls tiny 1-2 track releases toward prior (0.28) while rewarding deep album completion
    const priorK = 3.2
    const priorMean = 0.28
    const bayesianProportion =
      (effectiveLikedCount + priorK * priorMean) / (totalTracks + priorK)

    // Volume component (0..100): rewards having many liked tracks on an album (saturates smoothly around 14 tracks)
    const volumeComponent =
      Math.min(1, Math.log2(1 + effectiveLikedCount) / Math.log2(1 + 14)) * 100

    // Top tracks component (0..100)
    const topMatches = likedRecords
      .map((r) => r.topTrackInfo)
      .filter((t): t is UserTopTrackEntry => Boolean(t))
    const topTracksCount = topMatches.length
    const rawTopBoost = topMatches.reduce((acc, t) => acc + t.scoreBoost, 0)
    const topTracksBoostScore = Math.min(100, (rawTopBoost / 2.2) * 100)

    // Average popularity (0..100)
    const averagePopularity =
      likedRecords.length > 0
        ? likedRecords.reduce((sum, r) => sum + r.popularity, 0) /
          likedRecords.length
        : 50

    // Recency score (0..100)
    let latestLikedAt = ''
    let avgTimestamp = minTimestamp
    if (likedRecords.length > 0) {
      let tsSum = 0
      for (const r of likedRecords) {
        if (!latestLikedAt || r.addedAt > latestLikedAt) {
          latestLikedAt = r.addedAt
        }
        const ts = Date.parse(r.addedAt)
        tsSum += Number.isNaN(ts) ? minTimestamp : ts
      }
      avgTimestamp = tsSum / likedRecords.length
    }
    const recencyScore = Math.max(
      0,
      Math.min(
        100,
        ((avgTimestamp - minTimestamp) /
          Math.max(1, maxTimestamp - minTimestamp)) *
          100,
      ),
    )

    const proportionComponent = bayesianProportion * 100

    const weightedComposite =
      (proportionComponent * activeWeights.proportionWeight +
        volumeComponent * activeWeights.volumeWeight +
        topTracksBoostScore * activeWeights.topTracksWeight +
        recencyScore * activeWeights.recencyWeight) /
      totalWeightSum

    let finalScore = weightedComposite
    if (rankingMode === 'proportion') {
      finalScore = proportionLiked * 100
    } else if (rankingMode === 'count') {
      finalScore = Math.min(100, (effectiveLikedCount / 20) * 100)
    }

    const coverUrl =
      primaryAlbum.images?.[0]?.url ||
      primaryAlbum.images?.[1]?.url ||
      ''
    const fallbackCoverUrl = primaryAlbum.images?.find(
      (img) =>
        img.url && img.url !== coverUrl && img.url.startsWith('data:image/'),
    )?.url

    results.push({
      key: bucket.key,
      albumId: primaryAlbum.id,
      name: displayName,
      canonicalName,
      mergedEditionNames: Array.from(
        new Set(editions.map((e) => e.name)),
      ),
      albumType: primaryAlbum.album_type,
      artists: primaryAlbum.artists,
      primaryArtist,
      releaseDate: primaryAlbum.release_date || '',
      releaseYear: (primaryAlbum.release_date || '').slice(0, 4) || '—',
      label: hydrated?.label || undefined,
      coverUrl,
      fallbackCoverUrl,
      spotifyUrl:
        primaryAlbum.external_urls?.spotify ||
        `https://open.spotify.com/album/${primaryAlbum.id}`,
      likedCount: effectiveLikedCount,
      totalTracks,
      proportionLiked,
      averagePopularity,
      topTracksCount,
      topTracksBoostScore,
      recencyScore,
      bayesianProportion,
      finalScore,
      scoreBreakdown: {
        proportionComponent,
        volumeComponent,
        topTracksComponent: topTracksBoostScore,
        popularityComponent: averagePopularity,
        recencyComponent: recencyScore,
      },
      latestLikedAt,
      tracks,
      isTracklistComplete,
    })
  }

  // Sort according to selected ranking mode
  results.sort((a, b) => {
    if (rankingMode === 'proportion') {
      if (Math.abs(b.proportionLiked - a.proportionLiked) > 0.0001) {
        return b.proportionLiked - a.proportionLiked
      }
      if (b.likedCount !== a.likedCount) {
        return b.likedCount - a.likedCount
      }
      return b.finalScore - a.finalScore
    }
    if (rankingMode === 'count') {
      if (b.likedCount !== a.likedCount) {
        return b.likedCount - a.likedCount
      }
      return b.proportionLiked - a.proportionLiked
    }
    return b.finalScore - a.finalScore
  })

  return results
}

function isLikelySpotifyId(id: string | undefined, fallbackKey: string): boolean {
  return Boolean(id && id !== fallbackKey && /^[A-Za-z0-9]{10,}$/.test(id))
}

export function buildRankedArtists(
  dataset: RawLibraryDataset,
  scoredAlbums: ScoredAlbum[] = [],
): RankedArtist[] {
  // Build fast lookup for Top 50 tracks by ID and by normalized title + primary artist
  const topByTrackId = dataset.topTracksMap ?? {}
  const topByTitleArtist = new Map<string, UserTopTrackEntry>()
  const topEntriesByArtistKey = new Map<string, UserTopTrackEntry[]>()

  for (const entry of Object.values(topByTrackId)) {
    const artistKey = (entry.primaryArtistName || '').toLowerCase().trim()
    if (artistKey) {
      const list = topEntriesByArtistKey.get(artistKey) ?? []
      list.push(entry)
      topEntriesByArtistKey.set(artistKey, list)

      if (entry.normalizedTitle) {
        const key = `${artistKey}::${entry.normalizedTitle}`
        const prev = topByTitleArtist.get(key)
        topByTitleArtist.set(
          key,
          prev ? mergeTopTrackEntries(prev, entry) : entry,
        )
      }
    }
  }

  // Group qualifying scored albums by primary artist
  const albumsByArtistKey = new Map<
    string,
    { album: ScoredAlbum; globalRank: number }[]
  >()
  scoredAlbums.forEach((album, idx) => {
    const globalRank = idx + 1
    const primaryName =
      album.primaryArtist || album.artists[0]?.name || 'Unknown Artist'
    const key = primaryName.toLowerCase().trim() || 'unknown'
    const list = albumsByArtistKey.get(key) ?? []
    list.push({ album, globalRank })
    albumsByArtistKey.set(key, list)
  })

  interface ArtistBucket {
    artistKey: string
    artistId: string
    artistName: string
    artistSpotifyUrl: string
    tracksById: Map<string, ArtistLikedTrackEntry>
    years: number[]
    latestLikedAt: string
  }

  const artistBuckets = new Map<string, ArtistBucket>()

  for (const item of dataset.savedTracks) {
    const track = item?.track
    if (!track || !track.id || !track.album) continue

    const creditedArtists =
      track.artists && track.artists.length > 0
        ? track.artists
        : track.album.artists || []
    if (creditedArtists.length === 0) continue

    const albumImages = track.album.images || []
    const albumCoverUrl =
      albumImages[1]?.url || albumImages[0]?.url || albumImages[2]?.url || ''
    const albumFallbackCoverUrl =
      albumImages.find((img) => img.url?.startsWith('data:image/'))?.url ||
      albumImages[albumImages.length - 1]?.url ||
      undefined
    const releaseYear = (track.album.release_date || '').slice(0, 4)
    const parsedYear = Number.parseInt(releaseYear, 10)
    const addedAt = item.added_at || ''

    const normTitle = normalizeTrackTitle(track.name)
    const trackPrimaryArtistKey = (
      creditedArtists[0]?.name || ''
    )
      .toLowerCase()
      .trim()
    const matchedTopTrack =
      topByTrackId[track.id] ||
      (normTitle && trackPrimaryArtistKey
        ? topByTitleArtist.get(`${trackPrimaryArtistKey}::${normTitle}`)
        : undefined)

    const trackEntry: ArtistLikedTrackEntry = {
      trackId: track.id,
      name: track.name,
      albumId: track.album.id,
      albumName: track.album.name,
      albumCoverUrl,
      albumFallbackCoverUrl,
      releaseYear,
      addedAt,
      durationMs: track.duration_ms || 0,
      spotifyUrl: track.external_urls?.spotify,
      topTrackInfo: matchedTopTrack,
    }

    const seenArtistsOnTrack = new Set<string>()
    for (const artist of creditedArtists) {
      const artistName = (artist?.name || '').trim()
      const artistKey = artistName.toLowerCase()
      if (!artistKey || seenArtistsOnTrack.has(artistKey)) continue
      seenArtistsOnTrack.add(artistKey)

      const candidateId = artist.id || artistKey
      const candidateUrl =
        artist.external_urls?.spotify ||
        `https://open.spotify.com/search/${encodeURIComponent(artistName)}`

      let bucket = artistBuckets.get(artistKey)
      if (!bucket) {
        bucket = {
          artistKey,
          artistId: candidateId,
          artistName,
          artistSpotifyUrl: candidateUrl,
          tracksById: new Map(),
          years: [],
          latestLikedAt: addedAt,
        }
        artistBuckets.set(artistKey, bucket)
      } else {
        if (
          !isLikelySpotifyId(bucket.artistId, bucket.artistKey) &&
          isLikelySpotifyId(candidateId, bucket.artistKey)
        ) {
          bucket.artistId = candidateId
        }
        if (
          artist.external_urls?.spotify &&
          bucket.artistSpotifyUrl.includes('open.spotify.com/search/')
        ) {
          bucket.artistSpotifyUrl = artist.external_urls.spotify
        }
        if (addedAt > bucket.latestLikedAt) {
          bucket.latestLikedAt = addedAt
        }
      }

      if (!bucket.tracksById.has(track.id)) {
        bucket.tracksById.set(track.id, trackEntry)
        if (!Number.isNaN(parsedYear) && parsedYear > 1900) {
          bucket.years.push(parsedYear)
        }
      }
    }
  }

  const rankedArtists: RankedArtist[] = []
  for (const bucket of artistBuckets.values()) {
    const likedTracks = Array.from(bucket.tracksById.values()).sort((a, b) => {
      const rankA = a.topTrackInfo?.bestRank ?? Number.POSITIVE_INFINITY
      const rankB = b.topTrackInfo?.bestRank ?? Number.POSITIVE_INFINITY
      if (rankA !== rankB) return rankA - rankB
      if (b.addedAt !== a.addedAt) return b.addedAt.localeCompare(a.addedAt)
      return a.name.localeCompare(b.name)
    })

    // Collect Top 50 tracks from liked tracks and from topTracksMap for this artist
    const topTracksByKey = new Map<
      string,
      {
        trackId: string
        trackName: string
        albumName: string
        bestRank: number
        ranges: TopTrackTimeRange[]
      }
    >()

    for (const t of likedTracks) {
      if (!t.topTrackInfo) continue
      const dedupKey =
        t.topTrackInfo.normalizedTitle || t.topTrackInfo.trackId || t.trackId
      const existing = topTracksByKey.get(dedupKey)
      if (!existing || t.topTrackInfo.bestRank < existing.bestRank) {
        topTracksByKey.set(dedupKey, {
          trackId: t.topTrackInfo.trackId || t.trackId,
          trackName: t.name,
          albumName: t.albumName,
          bestRank: t.topTrackInfo.bestRank,
          ranges: t.topTrackInfo.ranges,
        })
      }
    }

    for (const entry of topEntriesByArtistKey.get(bucket.artistKey) ?? []) {
      const dedupKey = entry.normalizedTitle || entry.trackId
      const existing = topTracksByKey.get(dedupKey)
      if (!existing || entry.bestRank < existing.bestRank) {
        topTracksByKey.set(dedupKey, {
          trackId: entry.trackId,
          trackName: entry.track?.name || existing?.trackName || entry.normalizedTitle,
          albumName: entry.track?.album?.name || existing?.albumName || '',
          bestRank: entry.bestRank,
          ranges: entry.ranges,
        })
      }
    }

    const topTracksList = Array.from(topTracksByKey.values()).sort(
      (a, b) => a.bestRank - b.bestRank,
    )

    const artistAlbumEntries = albumsByArtistKey.get(bucket.artistKey) ?? []
    const rankedAlbums = artistAlbumEntries.map((entry, idx) => ({
      album: entry.album,
      globalRank: entry.globalRank,
      artistRank: idx + 1,
    }))

    let totalAlbumLiked = 0
    let totalCatalogTracks = 0
    for (const { album } of rankedAlbums) {
      totalAlbumLiked += album.likedCount
      totalCatalogTracks += album.totalTracks
    }

    const minYear = bucket.years.length > 0 ? Math.min(...bucket.years) : null
    const maxYear = bucket.years.length > 0 ? Math.max(...bucket.years) : null
    const eraSpan =
      minYear === null || maxYear === null
        ? '—'
        : minYear === maxYear
          ? String(minYear)
          : `${minYear}–${maxYear}`

    rankedArtists.push({
      artistKey: bucket.artistKey,
      artistId: bucket.artistId,
      artistName: bucket.artistName,
      artistSpotifyUrl: bucket.artistSpotifyUrl,
      artistImageUrl: dataset.artistImagesMap?.[bucket.artistId] || undefined,
      likedSongsCount: likedTracks.length,
      likedTracks,
      topTracksCount: topTracksList.length,
      topTracksList,
      qualifyingAlbumsCount: rankedAlbums.length,
      albums: rankedAlbums,
      catalogCompletionProportion:
        totalCatalogTracks > 0 ? totalAlbumLiked / totalCatalogTracks : 0,
      totalCatalogTracks,
      latestLikedAt: bucket.latestLikedAt,
      eraSpan,
    })
  }

  return rankedArtists.sort(
    (a, b) =>
      b.likedSongsCount - a.likedSongsCount ||
      b.topTracksCount - a.topTracksCount ||
      b.qualifyingAlbumsCount - a.qualifyingAlbumsCount ||
      a.artistName.localeCompare(b.artistName),
  )
}

export function sortRankedArtists(
  artists: RankedArtist[],
  sortMode: ArtistSortMode,
  searchQuery: string,
): RankedArtist[] {
  const q = searchQuery.trim().toLowerCase()
  const filtered = q
    ? artists.filter((a) => a.artistName.toLowerCase().includes(q))
    : [...artists]

  filtered.sort((a, b) => {
    if (sortMode === 'top_tracks') {
      return (
        b.topTracksCount - a.topTracksCount ||
        b.likedSongsCount - a.likedSongsCount ||
        a.artistName.localeCompare(b.artistName)
      )
    }
    if (sortMode === 'catalog_pct') {
      const aHasAlbums = a.qualifyingAlbumsCount > 0 ? 1 : 0
      const bHasAlbums = b.qualifyingAlbumsCount > 0 ? 1 : 0
      if (bHasAlbums !== aHasAlbums) return bHasAlbums - aHasAlbums
      if (
        Math.abs(
          b.catalogCompletionProportion - a.catalogCompletionProportion,
        ) > 0.0001
      ) {
        return b.catalogCompletionProportion - a.catalogCompletionProportion
      }
      return (
        b.likedSongsCount - a.likedSongsCount ||
        a.artistName.localeCompare(b.artistName)
      )
    }
    if (sortMode === 'name') {
      return a.artistName.localeCompare(b.artistName)
    }
    return (
      b.likedSongsCount - a.likedSongsCount ||
      b.topTracksCount - a.topTracksCount ||
      b.qualifyingAlbumsCount - a.qualifyingAlbumsCount ||
      a.artistName.localeCompare(b.artistName)
    )
  })

  return filtered
}

export type { SpotifySavedTrackItem }

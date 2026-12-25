// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import type {
  LoadingProgress,
  RawLibraryDataset,
  SpotifyAlbumFull,
  SpotifyAlbumSimple,
  SpotifyArtistSimple,
  SpotifySavedTrackItem,
  SpotifyTrackFull,
  SpotifyTrackSimple,
  SpotifyUserProfile,
  TopTrackTimeRange,
  UserTopTrackEntry,
} from '../types/spotify'
import {
  getCachedLikedSongs,
  setCachedLikedSongs,
} from '../../../shared/likedSongsCache'
import { normalizeAlbumTitle, normalizeTrackTitle } from './albumScorer'
import {
  getCachedHydratedAlbums,
  setCachedHydratedAlbum,
  setCachedLibraryDataset,
} from './libraryCache'

const API_BASE = 'https://api.spotify.com/v1'

export const DEFAULT_MAX_HYDRATE_ALBUMS = 600
export const SPOTIFY_ALBUMS_BATCH_SIZE = 20
export const SPOTIFY_ARTISTS_BATCH_SIZE = 50

async function spotifyFetch<T>(
  endpointOrUrl: string,
  accessToken: string,
  retries = 3,
): Promise<T> {
  const url = endpointOrUrl.startsWith('http')
    ? endpointOrUrl
    : `${API_BASE}${endpointOrUrl}`

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  })

  if (response.status === 429 && retries > 0) {
    const retryAfterSec = Number(response.headers.get('Retry-After') || '2')
    await new Promise((resolve) =>
      setTimeout(resolve, Math.max(1, retryAfterSec) * 1000),
    )
    return spotifyFetch<T>(endpointOrUrl, accessToken, retries - 1)
  }

  if (!response.ok) {
    const text = await response.text()
    throw new Error(`Spotify API error (${response.status}): ${text}`)
  }

  return (await response.json()) as T
}

interface PaginatedResponse<T> {
  items: T[]
  total: number
  limit: number
  offset: number
  next: string | null
}

export function selectCandidateAlbumIdsToHydrate(
  savedTracks: SpotifySavedTrackItem[],
  maxCandidates = DEFAULT_MAX_HYDRATE_ALBUMS,
): string[] {
  const albumLikedCounts = new Map<string, number>()
  const albumMetaById = new Map<string, SpotifyAlbumSimple>()
  const artistLikedCounts = new Map<string, number>()

  for (const item of savedTracks) {
    const alb = item?.track?.album
    if (!alb || !alb.id) continue

    albumLikedCounts.set(alb.id, (albumLikedCounts.get(alb.id) || 0) + 1)
    if (!albumMetaById.has(alb.id)) {
      albumMetaById.set(alb.id, alb)
    }

    const artists = [
      ...(item.track.artists || []),
      ...(alb.artists || []),
    ]
    const seenArtistKeys = new Set<string>()
    for (const art of artists) {
      const key = art?.id || art?.name?.toLowerCase().trim()
      if (key && !seenArtistKeys.has(key)) {
        seenArtistKeys.add(key)
        artistLikedCounts.set(key, (artistLikedCounts.get(key) || 0) + 1)
      }
    }
  }

  const scoredCandidates: Array<{ id: string; priority: number }> = []

  for (const [albId, directLikes] of albumLikedCounts.entries()) {
    const alb = albumMetaById.get(albId)
    if (!alb) continue

    // 1-track singles already have their entire tracklist in savedTracks, so skip hydrating them
    if ((alb.total_tracks || 0) <= 1 && alb.album_type === 'single') {
      continue
    }

    let maxArtistLikes = directLikes
    for (const art of alb.artists || []) {
      const key = art?.id || art?.name?.toLowerCase().trim()
      if (key) {
        maxArtistLikes = Math.max(
          maxArtistLikes,
          artistLikedCounts.get(key) || 0,
        )
      }
    }

    // Other liked songs by the same artist (e.g. standalone singles like "Savana", "Ease My Mind", "Psycho")
    const extraArtistLikes = Math.max(0, maxArtistLikes - directLikes)

    // Prioritize full albums and multi-track releases, boosting albums whose artist has extra liked singles
    const isFullAlbumBonus = alb.album_type === 'album' ? 30 : 0
    const deepTracklistBonus = (alb.total_tracks || 0) >= 5 ? 15 : 0
    const priority =
      directLikes * 10 +
      extraArtistLikes * 6 +
      isFullAlbumBonus +
      deepTracklistBonus

    scoredCandidates.push({ id: albId, priority })
  }

  return scoredCandidates
    .sort((a, b) => b.priority - a.priority)
    .slice(0, maxCandidates)
    .map((c) => c.id)
}

export async function discoverAndHydrateParentAlbumsForSingles(
  savedTracks: SpotifySavedTrackItem[],
  hydratedAlbumsMap: Record<string, SpotifyAlbumFull>,
  accessToken: string,
  maxArtists = 15,
): Promise<Record<string, SpotifyAlbumFull>> {
  // Build set of artist+track pairs already covered by hydrated full albums
  const coveredArtistTracks = new Set<string>()
  for (const alb of Object.values(hydratedAlbumsMap)) {
    if (!alb || alb.album_type !== 'album' || !alb.tracks?.items) continue
    for (const trk of alb.tracks.items) {
      const normTrack = normalizeTrackTitle(trk.name)
      const artists = [...(trk.artists || []), ...(alb.artists || [])]
      for (const art of artists) {
        if (art?.id) coveredArtistTracks.add(`${art.id}::${normTrack}`)
        if (art?.name) {
          coveredArtistTracks.add(`${art.name.toLowerCase().trim()}::${normTrack}`)
        }
      }
    }
  }

  // Group unmatched liked singles by artist ID
  const unmatchedSinglesByArtist = new Map<
    string,
    { artistId: string; artistName: string; normTitles: Set<string> }
  >()

  for (const item of savedTracks) {
    const alb = item?.track?.album
    if (!alb || alb.album_type !== 'single') continue

    const normTrack = normalizeTrackTitle(item.track.name)
    const primaryArtist = item.track.artists?.[0] || alb.artists?.[0]
    if (!primaryArtist?.id) continue

    const isCovered =
      coveredArtistTracks.has(`${primaryArtist.id}::${normTrack}`) ||
      (primaryArtist.name
        ? coveredArtistTracks.has(
            `${primaryArtist.name.toLowerCase().trim()}::${normTrack}`,
          )
        : false)

    if (isCovered) continue

    let entry = unmatchedSinglesByArtist.get(primaryArtist.id)
    if (!entry) {
      entry = {
        artistId: primaryArtist.id,
        artistName: primaryArtist.name || '',
        normTitles: new Set(),
      }
      unmatchedSinglesByArtist.set(primaryArtist.id, entry)
    }
    entry.normTitles.add(normTrack)
  }

  const candidateArtists = Array.from(unmatchedSinglesByArtist.values())
    .filter((a) => a.normTitles.size >= 2)
    .sort((a, b) => b.normTitles.size - a.normTitles.size)
    .slice(0, maxArtists)

  const discoveredMap: Record<string, SpotifyAlbumFull> = {}
  if (candidateArtists.length === 0) return discoveredMap

  const albumIdsToHydrate: Array<{
    albumId: string
    expectedTitles: Set<string>
  }> = []

  for (const artistEntry of candidateArtists) {
    try {
      const page = await spotifyFetch<PaginatedResponse<SpotifyAlbumSimple>>(
        `/artists/${artistEntry.artistId}/albums?include_groups=album&limit=6`,
        accessToken,
      )
      const seenCanonicalTitles = new Set<string>()
      for (const alb of page.items || []) {
        if (!alb?.id || alb.album_type !== 'album') continue
        if (alb.album_group && alb.album_group !== 'album') continue
        if (hydratedAlbumsMap[alb.id]) continue
        const canon = normalizeAlbumTitle(alb.name).toLowerCase()
        if (seenCanonicalTitles.has(canon)) continue
        seenCanonicalTitles.add(canon)
        albumIdsToHydrate.push({
          albumId: alb.id,
          expectedTitles: artistEntry.normTitles,
        })
        if (seenCanonicalTitles.size >= 2) break
      }
    } catch {
      // Ignore per-artist lookup errors gracefully
    }
  }

  const uniqueAlbumIds = Array.from(
    new Set(albumIdsToHydrate.map((b) => b.albumId)),
  )
  const fetchedAlbums = await fetchAlbumsBatchFull(uniqueAlbumIds, accessToken)

  for (const entry of albumIdsToHydrate) {
    const fullAlb = fetchedAlbums[entry.albumId]
    if (!fullAlb?.id) continue
    const matchesAnySingle = (fullAlb.tracks?.items || []).some((trk) =>
      entry.expectedTitles.has(normalizeTrackTitle(trk.name)),
    )
    if (matchesAnySingle) {
      discoveredMap[fullAlb.id] = fullAlb
    }
  }

  return discoveredMap
}

async function hydrateRemainingAlbumTracks(
  alb: SpotifyAlbumFull,
  accessToken: string,
): Promise<SpotifyAlbumFull> {
  // If the album has more than 50 tracks (or a paginated `tracks.next` cursor),
  // fetch all remaining pages from /v1/albums/{id}/tracks so the tracklist is complete.
  let nextTracksUrl: string | null =
    alb.tracks?.next ??
    (alb.total_tracks > (alb.tracks?.items?.length || 0)
      ? `/albums/${alb.id}/tracks?limit=50&offset=${alb.tracks?.items?.length || 50}`
      : null)

  while (nextTracksUrl) {
    try {
      const tracksPage = await spotifyFetch<
        PaginatedResponse<SpotifyTrackSimple>
      >(nextTracksUrl, accessToken)
      if (tracksPage.items?.length) {
        alb.tracks.items.push(...tracksPage.items)
      }
      nextTracksUrl = tracksPage.next
    } catch {
      // Stop paginating this album's extra tracks if an error occurs
      break
    }
  }

  if (alb.tracks) {
    alb.tracks.next = null
  }
  await setCachedHydratedAlbum(alb)
  return alb
}

export async function fetchSingleAlbumFull(
  albumId: string,
  accessToken: string,
): Promise<SpotifyAlbumFull> {
  const cached = await getCachedHydratedAlbums([albumId])
  if (cached[albumId]) {
    return cached[albumId]
  }

  const alb = await spotifyFetch<SpotifyAlbumFull>(
    `/albums/${albumId}`,
    accessToken,
  )

  return hydrateRemainingAlbumTracks(alb, accessToken)
}

export async function fetchAlbumsBatchFull(
  albumIds: string[],
  accessToken: string,
  options?: {
    onBatchHydrated?: (albums: SpotifyAlbumFull[]) => void
  },
): Promise<Record<string, SpotifyAlbumFull>> {
  const uniqueIds = Array.from(new Set(albumIds.filter(Boolean)))
  if (uniqueIds.length === 0) return {}

  const cached = await getCachedHydratedAlbums(uniqueIds)
  const result: Record<string, SpotifyAlbumFull> = { ...cached }
  const cachedHits = Object.values(cached)
  if (cachedHits.length > 0) {
    options?.onBatchHydrated?.(cachedHits)
  }

  const uncachedIds = uniqueIds.filter((id) => !result[id])
  for (let i = 0; i < uncachedIds.length; i += SPOTIFY_ALBUMS_BATCH_SIZE) {
    const chunk = uncachedIds.slice(i, i + SPOTIFY_ALBUMS_BATCH_SIZE)
    const chunkHydrated: SpotifyAlbumFull[] = []

    try {
      const batchResp = await spotifyFetch<{
        albums: Array<SpotifyAlbumFull | null>
      }>(`/albums?ids=${chunk.join(',')}`, accessToken)

      for (const alb of batchResp.albums || []) {
        if (!alb?.id) continue
        const complete = await hydrateRemainingAlbumTracks(alb, accessToken)
        result[complete.id] = complete
        chunkHydrated.push(complete)
      }
    } catch {
      // Fallback to individual GET /v1/albums/{id} waves if batch endpoint fails
      for (let j = 0; j < chunk.length; j += 6) {
        const wave = chunk.slice(j, j + 6)
        const settled = await Promise.allSettled(
          wave.map((id) => fetchSingleAlbumFull(id, accessToken)),
        )
        for (const res of settled) {
          if (res.status === 'fulfilled' && res.value?.id) {
            result[res.value.id] = res.value
            chunkHydrated.push(res.value)
          }
        }
      }
    }

    if (chunkHydrated.length > 0) {
      options?.onBatchHydrated?.(chunkHydrated)
    }
  }

  return result
}

function pickBestArtistImageUrl(
  images?: Array<{ url: string; width?: number | null; height?: number | null }>,
): string | undefined {
  if (!images || images.length === 0) return undefined
  // Prefer high-resolution portrait (usually index 0, ~640x640) for full artist cards
  return images[0]?.url || images.find((img) => Boolean(img?.url))?.url || undefined
}

export async function fetchTopArtistsImages(
  accessToken: string,
): Promise<Record<string, string>> {
  const imagesMap: Record<string, string> = {}
  const ranges: TopTrackTimeRange[] = ['long_term', 'medium_term', 'short_term']

  for (const range of ranges) {
    try {
      const resp = await spotifyFetch<
        PaginatedResponse<{
          id: string
          images?: Array<{ url: string; width?: number | null; height?: number | null }>
        }>
      >(`/me/top/artists?limit=50&time_range=${range}`, accessToken)
      for (const artist of resp.items || []) {
        if (!artist?.id || imagesMap[artist.id]) continue
        const url = pickBestArtistImageUrl(artist.images)
        if (url) {
          imagesMap[artist.id] = url
        }
      }
    } catch {
      // Continue gracefully if user-top-read has no artist data for this window
    }
  }

  return imagesMap
}

export async function fetchSingleArtistImage(
  artistId: string,
  accessToken: string,
): Promise<string | null> {
  if (!artistId) return null
  try {
    const artist = await spotifyFetch<{
      id: string
      images?: Array<{ url: string; width?: number | null; height?: number | null }>
    }>(`/artists/${artistId}`, accessToken)
    return pickBestArtistImageUrl(artist?.images) ?? null
  } catch {
    return null
  }
}

export async function fetchArtistImagesBatch(
  artistIds: string[],
  accessToken: string,
  options?: { maxSingleFallback?: number },
): Promise<Record<string, string>> {
  const uniqueIds = Array.from(new Set(artistIds.filter(Boolean)))
  const imagesMap: Record<string, string> = {}
  if (uniqueIds.length === 0) return imagesMap

  const remainingForSingleFallback: string[] = []
  let batchEndpointBlocked = false

  for (let i = 0; i < uniqueIds.length; i += SPOTIFY_ARTISTS_BATCH_SIZE) {
    const chunk = uniqueIds.slice(i, i + SPOTIFY_ARTISTS_BATCH_SIZE)
    if (batchEndpointBlocked) {
      remainingForSingleFallback.push(...chunk)
      continue
    }

    try {
      const resp = await spotifyFetch<{
        artists: Array<{
          id: string
          images?: Array<{ url: string; width?: number | null; height?: number | null }>
        } | null>
      }>(`/artists?ids=${chunk.join(',')}`, accessToken)

      for (const artist of resp.artists || []) {
        if (!artist?.id) continue
        const url = pickBestArtistImageUrl(artist.images)
        if (url) {
          imagesMap[artist.id] = url
        }
      }
    } catch {
      // Batch GET /v1/artists?ids=... may be restricted in Personal Tier; fall back to single-artist GET
      batchEndpointBlocked = true
      remainingForSingleFallback.push(...chunk)
    }
  }

  const maxSingleFallback = options?.maxSingleFallback ?? 60
  if (remainingForSingleFallback.length > 0 && maxSingleFallback > 0) {
    const fallbackTargets = remainingForSingleFallback.slice(0, maxSingleFallback)
    const WAVE_SIZE = 5
    for (let i = 0; i < fallbackTargets.length; i += WAVE_SIZE) {
      const wave = fallbackTargets.slice(i, i + WAVE_SIZE)
      const results = await Promise.allSettled(
        wave.map(async (id) => ({
          id,
          url: await fetchSingleArtistImage(id, accessToken),
        })),
      )
      for (const res of results) {
        if (res.status === 'fulfilled' && res.value.url) {
          imagesMap[res.value.id] = res.value.url
        }
      }
    }
  }

  return imagesMap
}

function sanitizeSpotifyTrack(track: SpotifyTrackFull): SpotifyTrackFull {
  const safeArtists = Array.isArray(track.artists)
    ? track.artists.filter((a): a is SpotifyArtistSimple => Boolean(a))
    : []
  const safeAlbum: SpotifyAlbumSimple = track.album
    ? {
        ...track.album,
        name: track.album.name || 'Unknown Album',
        artists: Array.isArray(track.album.artists)
          ? track.album.artists.filter((a): a is SpotifyArtistSimple => Boolean(a))
          : [],
        images: Array.isArray(track.album.images) ? track.album.images : [],
      }
    : track.album

  return {
    ...track,
    name: track.name || 'Untitled Track',
    artists: safeArtists,
    album: safeAlbum,
  }
}

export async function fetchUserLibraryAndMetadata(
  accessToken: string,
  onProgress: (progress: LoadingProgress) => void,
  options?: { skipLikedSongsCache?: boolean },
): Promise<RawLibraryDataset> {
  const recentItems: string[] = []
  const pushRecent = (label: string) => {
    recentItems.unshift(label)
    if (recentItems.length > 6) recentItems.pop()
  }

  // Stage 1: User Profile
  onProgress({
    stage: 'profile',
    stageLabel: 'Connecting to Spotify Profile',
    detail: 'Verifying account & library permissions…',
    likedFetched: 0,
    likedTotal: 0,
    albumsHydrated: 0,
    albumsTotal: 0,
    recentItems: [...recentItems],
    percent: 4,
  })

  const user = await spotifyFetch<SpotifyUserProfile>('/me', accessToken)
  pushRecent(`Connected as ${user.display_name || user.id}`)

  // Stage 2: Fetch all Liked Songs (/me/tracks), checking shared 24h SpotKit cache first
  const savedTracks: SpotifySavedTrackItem[] = []
  let totalLiked = 0
  const cachedLiked = options?.skipLikedSongsCache
    ? null
    : await getCachedLikedSongs<SpotifyTrackFull>(user.id)

  if (cachedLiked) {
    for (const item of cachedLiked.items) {
      if (
        item?.track &&
        item.track.album &&
        item.track.id &&
        !((item.track as { is_local?: boolean }).is_local)
      ) {
        savedTracks.push({
          ...item,
          track: sanitizeSpotifyTrack(item.track),
        })
      }
    }
    totalLiked = savedTracks.length
    pushRecent(
      `Restored ${savedTracks.length.toLocaleString()} Liked Songs from shared SpotKit cache`,
    )
    onProgress({
      stage: 'liked_songs',
      stageLabel: 'Scanning Your Liked Songs',
      detail: `Restored ${savedTracks.length.toLocaleString()} Liked Songs from shared cache…`,
      likedFetched: savedTracks.length,
      likedTotal: totalLiked,
      albumsHydrated: 0,
      albumsTotal: 0,
      recentItems: [...recentItems],
      percent: 60,
    })
  } else {
    const rawItemsToCache: Array<{ added_at: string; track: SpotifyTrackFull }> =
      []
    let nextUrl: string | null = '/me/tracks?limit=50&offset=0'

    while (nextUrl) {
      const page: PaginatedResponse<SpotifySavedTrackItem> =
        await spotifyFetch<PaginatedResponse<SpotifySavedTrackItem>>(
          nextUrl,
          accessToken,
        )
      const items = Array.isArray(page.items) ? page.items : []
      totalLiked = page.total || savedTracks.length + items.length

      let sampleItem: SpotifyTrackFull | null = null
      for (const item of items) {
        const rawTrack = item?.track as
          | (SpotifyTrackFull & { is_local?: boolean })
          | null
          | undefined
        if (!rawTrack || !rawTrack.id || rawTrack.is_local) continue

        // Preserve full raw Spotify track payload for cross-tool cache sharing
        rawItemsToCache.push({
          added_at: item.added_at,
          track: rawTrack,
        })

        if (rawTrack.album) {
          const normalizedTrack = sanitizeSpotifyTrack(rawTrack)
          savedTracks.push({
            ...item,
            track: normalizedTrack,
          })
          if (!sampleItem) {
            sampleItem = normalizedTrack
          }
        }
      }

      if (sampleItem) {
        pushRecent(
          `Liked: "${sampleItem.name}" — ${sampleItem.artists?.[0]?.name ?? 'Unknown'} (${sampleItem.album?.name ?? 'Unknown Album'})`,
        )
      }

      const ratio =
        totalLiked > 0 ? Math.min(1, savedTracks.length / totalLiked) : 1
      onProgress({
        stage: 'liked_songs',
        stageLabel: 'Scanning Your Liked Songs',
        detail: `Loaded ${savedTracks.length.toLocaleString()} of ${totalLiked.toLocaleString()} liked tracks…`,
        likedFetched: savedTracks.length,
        likedTotal: totalLiked,
        albumsHydrated: 0,
        albumsTotal: 0,
        recentItems: [...recentItems],
        percent: Math.round(8 + ratio * 52),
      })

      nextUrl = page.next
    }

    await setCachedLikedSongs(user.id, rawItemsToCache)
  }

  // Stage 3: Fetch User's Top Tracks across short, medium, and long term
  onProgress({
    stage: 'top_tracks',
    stageLabel: 'Analyzing Heavy Rotation (Top Tracks)',
    detail: 'Checking short-term, 6-month, and all-time most played songs…',
    likedFetched: savedTracks.length,
    likedTotal: totalLiked,
    albumsHydrated: 0,
    albumsTotal: 0,
    recentItems: [...recentItems],
    percent: 64,
  })

  const topTracksMap: Record<string, UserTopTrackEntry> = {}
  const ranges: TopTrackTimeRange[] = ['short_term', 'medium_term', 'long_term']

  for (const range of ranges) {
    try {
      const topPage = await spotifyFetch<PaginatedResponse<SpotifyTrackFull>>(
        `/me/top/tracks?limit=50&time_range=${range}`,
        accessToken,
      )
      const topItems = Array.isArray(topPage.items) ? topPage.items : []
      topItems.forEach((rawTrack, idx) => {
        if (!rawTrack?.id) return
        const track = sanitizeSpotifyTrack(rawTrack)
        const rank = idx + 1
        const existing = topTracksMap[track.id]
        const rankBoost = (51 - rank) / 50 // 1.0 for #1 down to 0.02 for #50
        if (!existing) {
          topTracksMap[track.id] = {
            trackId: track.id,
            normalizedTitle: normalizeTrackTitle(track.name),
            primaryArtistName: (track.artists?.[0]?.name || '').toLowerCase(),
            bestRank: rank,
            ranges: [range],
            rankByRange: { [range]: rank },
            scoreBoost: rankBoost,
            track,
          }
        } else {
          existing.bestRank = Math.min(existing.bestRank, rank)
          if (!existing.track) {
            existing.track = track
          }
          if (!existing.ranges.includes(range)) {
            existing.ranges.push(range)
          }
          existing.rankByRange = {
            ...existing.rankByRange,
            [range]: Math.min(existing.rankByRange?.[range] ?? rank, rank),
          }
          existing.scoreBoost = Math.min(
            1,
            Math.max(existing.scoreBoost, rankBoost) + 0.12 * (existing.ranges.length - 1),
          )
        }
      })
    } catch {
      // Continue gracefully if user-top-read has no data
    }
  }

  pushRecent(
    `Indexed ${Object.keys(topTracksMap).length} unique Top Tracks across time scopes`,
  )

  // Stage 4: Determine candidate albums to hydrate full tracklists via batched GET /v1/albums?ids=...
  // Spotify restored bulk `GET /v1/albums?ids=...` (up to 20 per request) in the Dec 2026 Personal Tier update,
  // with single-album fallback and `>50`-track pagination for deluxe/box-set releases.
  const candidateAlbumIds = selectCandidateAlbumIdsToHydrate(
    savedTracks,
    DEFAULT_MAX_HYDRATE_ALBUMS,
  )

  const cachedAlbumsMap = await getCachedHydratedAlbums(candidateAlbumIds)
  const hydratedAlbumsMap: Record<string, SpotifyAlbumFull> = {
    ...cachedAlbumsMap,
  }
  const uncachedAlbumIds = candidateAlbumIds.filter(
    (id) => !hydratedAlbumsMap[id],
  )
  const cachedCount = candidateAlbumIds.length - uncachedAlbumIds.length
  if (cachedCount > 0) {
    pushRecent(
      `Restored ${cachedCount} album tracklists from local cache`,
    )
  }

  let hydratedCount = cachedCount
  if (uncachedAlbumIds.length > 0) {
    const batchHydrated = await fetchAlbumsBatchFull(
      uncachedAlbumIds,
      accessToken,
      {
        onBatchHydrated: (chunkAlbums) => {
          for (const alb of chunkAlbums) {
            hydratedAlbumsMap[alb.id] = alb
          }
          hydratedCount = Math.min(
            candidateAlbumIds.length,
            hydratedCount + chunkAlbums.length,
          )
          const firstHydrated = chunkAlbums[0]
          if (firstHydrated) {
            pushRecent(
              `Hydrated tracklist: ${firstHydrated.name} (${firstHydrated.total_tracks} tracks)`,
            )
          }
          const ratio =
            candidateAlbumIds.length > 0
              ? hydratedCount / candidateAlbumIds.length
              : 1
          onProgress({
            stage: 'album_hydration',
            stageLabel: 'Hydrating Complete Album Tracklists',
            detail: `Fetched full tracklists for ${hydratedCount} of ${candidateAlbumIds.length} candidate albums…`,
            likedFetched: savedTracks.length,
            likedTotal: totalLiked,
            albumsHydrated: hydratedCount,
            albumsTotal: candidateAlbumIds.length,
            recentItems: [...recentItems],
            percent: Math.round(70 + ratio * 23),
          })
        },
      },
    )
    Object.assign(hydratedAlbumsMap, batchHydrated)
  }

  // Stage 4b: Discover parent LPs for artists where the user liked 2+ standalone singles (e.g. pre-release singles for an album)
  const discoveredParentAlbums = await discoverAndHydrateParentAlbumsForSingles(
    savedTracks,
    hydratedAlbumsMap,
    accessToken,
  )
  for (const alb of Object.values(discoveredParentAlbums)) {
    hydratedAlbumsMap[alb.id] = alb
    pushRecent(
      `Matched singles to parent album: ${alb.name} (${alb.total_tracks} tracks)`,
    )
  }

  // Stage 4c: Artist profile photos (Top Artists metadata + batched/single artist lookup)
  const artistImagesMap: Record<string, string> = await fetchTopArtistsImages(
    accessToken,
  )
  const artistLikedCounts = new Map<string, number>()
  for (const item of savedTracks) {
    const creditedArtists =
      item?.track?.artists?.length
        ? item.track.artists
        : item?.track?.album?.artists || []
    const seenOnTrack = new Set<string>()
    for (const art of creditedArtists) {
      if (!art?.id || seenOnTrack.has(art.id)) continue
      seenOnTrack.add(art.id)
      artistLikedCounts.set(art.id, (artistLikedCounts.get(art.id) || 0) + 1)
    }
  }
  const topArtistIds = Array.from(artistLikedCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 200)
    .map(([id]) => id)
    .filter((id) => !artistImagesMap[id])
  const fetchedArtistImages = await fetchArtistImagesBatch(
    topArtistIds,
    accessToken,
    { maxSingleFallback: 60 },
  )
  Object.assign(artistImagesMap, fetchedArtistImages)

  onProgress({
    stage: 'scoring',
    stageLabel: 'Computing Album Scores & Rankings',
    detail: 'Calculating proportions, Bayesian confidence, and Top Track boosts…',
    likedFetched: savedTracks.length,
    likedTotal: totalLiked,
    albumsHydrated: candidateAlbumIds.length,
    albumsTotal: candidateAlbumIds.length,
    recentItems: [...recentItems],
    percent: 100,
  })

  const datasetResult: RawLibraryDataset = {
    user,
    savedTracks,
    topTracksMap,
    hydratedAlbumsMap,
    artistImagesMap,
    isDemo: false,
    fetchedAt: new Date().toISOString(),
  }

  await setCachedLibraryDataset(datasetResult)
  return datasetResult
}

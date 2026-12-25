// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearCachedLikedSongs,
  getCachedLikedSongs,
  setCachedLikedSongs,
} from '../../../shared/likedSongsCache'
import { clearCachedCrates, setCachedTrackFeatures } from './crateCache'
import { fetchAndAnalyzeCrate, fetchAndAnalyzeSingleTrack } from './spotifyApi'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('spotifyApi null-safety guards', () => {
  afterEach(async () => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    await clearCachedCrates()
    await clearCachedLikedSongs()
  })

  it('skips local/null-artists tracks on /me/tracks without crashing progress sampling', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/v1/me')) {
        return jsonResponse({ id: 'user1', display_name: 'DJ Test' })
      }
      if (url.includes('/v1/me/tracks')) {
        return jsonResponse({
          items: [
            {
              added_at: '2026-01-01T00:00:00Z',
              track: {
                id: 'local_1',
                name: 'Local File',
                is_local: true,
                artists: null,
                album: null,
                duration_ms: 180000,
              },
            },
            {
              added_at: '2026-01-02T00:00:00Z',
              track: {
                id: 'playable_null_artists',
                name: 'Mystery Dub',
                is_local: false,
                artists: null,
                album: { id: 'alb1', name: 'White Label', images: [] },
                duration_ms: 240000,
              },
            },
            {
              added_at: '2026-01-03T00:00:00Z',
              track: {
                id: 'playable_normal',
                name: 'Normal Track',
                is_local: false,
                artists: [{ id: 'art1', name: 'Normal Artist' }],
                album: { id: 'alb2', name: 'LP', images: [] },
                duration_ms: 210000,
              },
            },
          ],
          total: 3,
          limit: 50,
          offset: 0,
          next: null,
        })
      }
      if (url.includes('/v1/audio-features')) {
        return jsonResponse({ error: { status: 403, message: 'Forbidden' } }, 403)
      }
      if (url.includes('api.reccobeats.com')) {
        return jsonResponse({ content: [] })
      }
      throw new Error(`Unexpected fetch URL: ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)

    const progressUpdates: string[] = []
    const crate = await fetchAndAnalyzeCrate({
      accessToken: 'test-token',
      sourceMode: 'liked',
      onProgress: (p) => {
        if (p.recentLogs[0]) progressUpdates.push(p.recentLogs[0])
      },
    })

    expect(crate.tracks).toHaveLength(2)
    expect(crate.tracks[0].id).toBe('playable_null_artists')
    expect(crate.tracks[0].artists).toEqual([])
    expect(crate.tracks[0].artistNames).toBe('Unknown Artist')
    expect(crate.tracks[1].id).toBe('playable_normal')
    expect(crate.tracks[1].artistNames).toBe('Normal Artist')
    expect(progressUpdates.some((l) => l.includes('Mystery Dub — Unknown'))).toBe(true)
  })

  it('handles public playlists with local null-artists first items and null artist entries', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/v1/me')) {
        return jsonResponse({ id: 'user1', display_name: 'DJ Test' })
      }
      if (url.includes('/v1/playlists/pl12345678901234567890/items')) {
        return jsonResponse({ items: [], total: 2, limit: 100, offset: 1, next: null })
      }
      if (url.includes('/v1/playlists/pl12345678901234567890')) {
        return jsonResponse({
          id: 'pl12345678901234567890',
          name: 'Test Crate',
          owner: { display_name: 'Curator' },
          items: {
            total: 2,
            next: null,
            items: [
              {
                added_at: '2026-01-01T00:00:00Z',
                item: {
                  id: 'local_pl',
                  name: 'Local Track',
                  is_local: true,
                  artists: null,
                },
              },
              {
                added_at: '2026-01-02T00:00:00Z',
                item: {
                  id: 'trk_pl_1',
                  name: 'Playlist Gem',
                  is_local: false,
                  artists: [null, { id: 'a1', name: 'DJ Test' }],
                  album: { id: 'alb1', name: 'EP', images: [] },
                  duration_ms: 200000,
                },
              },
            ],
          },
        })
      }
      if (url.includes('/v1/audio-features')) {
        return jsonResponse({ error: { status: 403, message: 'Forbidden' } }, 403)
      }
      if (url.includes('api.reccobeats.com')) {
        return jsonResponse({ content: [] })
      }
      throw new Error(`Unexpected fetch URL: ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)

    const crate = await fetchAndAnalyzeCrate({
      accessToken: 'test-token',
      sourceMode: 'playlist',
      playlistUrl: 'https://open.spotify.com/playlist/pl12345678901234567890',
      onProgress: () => {},
    })

    expect(crate.tracks).toHaveLength(1)
    expect(crate.tracks[0].id).toBe('trk_pl_1')
    expect(crate.tracks[0].artists).toEqual(['DJ Test'])
    expect(crate.tracks[0].artistNames).toBe('DJ Test')
  })

  it('analyzes a single track URL cleanly even when Spotify returns artists: null', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/v1/tracks/5TFD2bmFKGhoCRbX61nXY5')) {
        return jsonResponse({
          id: '5TFD2bmFKGhoCRbX61nXY5',
          name: 'Anchor Song',
          artists: null,
          album: { id: 'alb_a', name: 'Single', images: [] },
          duration_ms: 195000,
        })
      }
      if (url.includes('/v1/audio-features')) {
        return jsonResponse({ error: { status: 403, message: 'Forbidden' } }, 403)
      }
      if (url.includes('api.reccobeats.com')) {
        return jsonResponse({ content: [] })
      }
      throw new Error(`Unexpected fetch URL: ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)

    const track = await fetchAndAnalyzeSingleTrack(
      'test-token',
      'https://open.spotify.com/track/5TFD2bmFKGhoCRbX61nXY5?si=89bec7cb02904927',
    )

    expect(track.id).toBe('5TFD2bmFKGhoCRbX61nXY5')
    expect(track.artists).toEqual([])
    expect(track.artistNames).toBe('Unknown Artist')
    expect(track.bpm).toBeGreaterThan(0)
    expect(track.camelot).toMatch(/^\d+[AB]$/)
  })

  it('reuses cached track audio features and skips /audio-features and ReccoBeats calls', async () => {
    await setCachedTrackFeatures([
      {
        trackId: 'cached_trk_1',
        feat: {
          id: 'cached_trk_1',
          tempo: 126,
          key: 0,
          mode: 1,
          energy: 0.85,
          danceability: 0.8,
          valence: 0.6,
        },
        source: 'reccobeats',
      },
    ])

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/v1/me')) {
        return jsonResponse({ id: 'user1', display_name: 'DJ Test' })
      }
      if (url.includes('/v1/me/tracks')) {
        return jsonResponse({
          items: [
            {
              added_at: '2026-01-03T00:00:00Z',
              track: {
                id: 'cached_trk_1',
                name: 'Cached Track',
                is_local: false,
                artists: [{ id: 'art1', name: 'Cached Artist' }],
                album: { id: 'alb1', name: 'LP', images: [] },
                duration_ms: 210000,
              },
            },
          ],
          total: 1,
          limit: 50,
          offset: 0,
          next: null,
        })
      }
      throw new Error(`Unexpected network call for cached track: ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)

    const crate = await fetchAndAnalyzeCrate({
      accessToken: 'test-token',
      sourceMode: 'liked',
      onProgress: () => {},
    })

    expect(crate.tracks).toHaveLength(1)
    expect(crate.tracks[0].bpm).toBe(126)
    expect(crate.tracks[0].featureSource).toBe('reccobeats')
    expect(crate.featureSummary.reccobeats).toBe(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('populates the shared Liked Songs cache and reuses it on subsequent calls without hitting /me/tracks', async () => {
    let meTracksCalls = 0
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/v1/me')) {
        return jsonResponse({ id: 'shared_dj', display_name: 'DJ Shared' })
      }
      if (url.includes('/v1/me/tracks')) {
        meTracksCalls += 1
        return jsonResponse({
          items: [
            {
              added_at: '2026-01-03T00:00:00Z',
              track: {
                id: 'trk_shared_dj',
                name: 'Club Weapon',
                is_local: false,
                artists: [{ id: 'art1', name: 'Producer' }],
                album: {
                  id: 'alb1',
                  name: 'Club EP',
                  album_type: 'single',
                  total_tracks: 4,
                  images: [],
                },
                duration_ms: 220000,
              },
            },
          ],
          total: 1,
          limit: 50,
          offset: 0,
          next: null,
        })
      }
      if (url.includes('/v1/audio-features')) {
        return jsonResponse({ error: { status: 403, message: 'Forbidden' } }, 403)
      }
      if (url.includes('api.reccobeats.com')) {
        return jsonResponse({ content: [] })
      }
      throw new Error(`Unexpected fetch URL: ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)

    await fetchAndAnalyzeCrate({
      accessToken: 'test-token',
      sourceMode: 'liked',
      onProgress: () => {},
    })
    expect(meTracksCalls).toBe(1)

    const cached = await getCachedLikedSongs<{
      id: string
      album?: { album_type?: string; total_tracks?: number }
    }>('shared_dj')
    expect(cached).not.toBeNull()
    expect(cached?.items).toHaveLength(1)
    expect(cached?.items[0].track?.album?.album_type).toBe('single')
    expect(cached?.items[0].track?.album?.total_tracks).toBe(4)

    // Second call for the same user should reuse shared cache and skip /me/tracks
    const crate2 = await fetchAndAnalyzeCrate({
      accessToken: 'test-token',
      sourceMode: 'liked',
      onProgress: () => {},
    })
    expect(meTracksCalls).toBe(1)
    expect(crate2.tracks).toHaveLength(1)
    expect(crate2.tracks[0].id).toBe('trk_shared_dj')

    // Explicit skipLikedSongsCache: true should bypass shared cache
    await fetchAndAnalyzeCrate({
      accessToken: 'test-token',
      sourceMode: 'liked',
      skipLikedSongsCache: true,
      onProgress: () => {},
    })
    expect(meTracksCalls).toBe(2)
  })

  it('does not reuse another user’s shared Liked Songs cache', async () => {
    await setCachedLikedSongs('other_dj', [
      {
        added_at: '2026-01-01T00:00:00Z',
        track: {
          id: 'other_trk',
          name: 'Other Track',
          is_local: false,
          artists: [{ id: 'a1', name: 'Other' }],
          album: { id: 'alb1', name: 'LP', images: [] },
          duration_ms: 190000,
        },
      },
    ])

    let meTracksCalls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/v1/me')) {
          return jsonResponse({ id: 'active_dj', display_name: 'Active DJ' })
        }
        if (url.includes('/v1/me/tracks')) {
          meTracksCalls += 1
          return jsonResponse({
            items: [
              {
                added_at: '2026-01-04T00:00:00Z',
                track: {
                  id: 'active_trk',
                  name: 'Active Track',
                  is_local: false,
                  artists: [{ id: 'a2', name: 'Active' }],
                  album: { id: 'alb2', name: 'LP2', images: [] },
                  duration_ms: 200000,
                },
              },
            ],
            total: 1,
            limit: 50,
            offset: 0,
            next: null,
          })
        }
        if (url.includes('/v1/audio-features')) {
          return jsonResponse({ error: { status: 403, message: 'Forbidden' } }, 403)
        }
        if (url.includes('api.reccobeats.com')) {
          return jsonResponse({ content: [] })
        }
        throw new Error(`Unexpected fetch URL: ${url}`)
      }),
    )

    const crate = await fetchAndAnalyzeCrate({
      accessToken: 'test-token',
      sourceMode: 'liked',
      onProgress: () => {},
    })
    expect(meTracksCalls).toBe(1)
    expect(crate.tracks).toHaveLength(1)
    expect(crate.tracks[0].id).toBe('active_trk')
  })
})

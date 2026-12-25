// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearCachedLikedSongs,
  getCachedLikedSongs,
  setCachedLikedSongs,
} from '../../../shared/likedSongsCache'
import { clearCachedLibraryDataset } from './libraryCache'
import { fetchUserLibraryAndMetadata } from './spotifyApi'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('TopAlbums spotifyApi null-safety guards', () => {
  afterEach(async () => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    await clearCachedLibraryDataset()
    await clearCachedLikedSongs()
  })

  it('handles /me/tracks items with null album or null artists without crashing', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/v1/me')) {
        return jsonResponse({ id: 'user1', display_name: 'Listener' })
      }
      if (url.includes('/v1/me/tracks')) {
        return jsonResponse({
          items: [
            {
              added_at: '2026-01-01T00:00:00Z',
              track: {
                id: 'local_1',
                name: 'Local File',
                artists: null,
                album: null,
                duration_ms: 180000,
              },
            },
            {
              added_at: '2026-01-02T00:00:00Z',
              track: {
                id: 'trk_null_artists',
                name: 'Mystery Track',
                artists: null,
                album: {
                  id: 'alb1',
                  name: 'Test Album',
                  album_type: 'album',
                  total_tracks: 1,
                  release_date: '2025-01-01',
                  images: [],
                  artists: null,
                },
                duration_ms: 200000,
                track_number: 1,
                disc_number: 1,
                popularity: 50,
              },
            },
          ],
          total: 2,
          limit: 50,
          offset: 0,
          next: null,
        })
      }
      if (url.includes('/v1/me/top/tracks')) {
        return jsonResponse({ items: [], total: 0, limit: 50, offset: 0, next: null })
      }
      if (url.includes('/v1/albums')) {
        return jsonResponse({ albums: [] })
      }
      if (url.includes('/v1/artists')) {
        return jsonResponse({ artists: [] })
      }
      throw new Error(`Unexpected fetch URL: ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)

    const dataset = await fetchUserLibraryAndMetadata('test-token', () => {})

    expect(dataset.savedTracks).toHaveLength(1)
    expect(dataset.savedTracks[0].track.id).toBe('trk_null_artists')
    expect(dataset.savedTracks[0].track.artists).toEqual([])
    expect(dataset.savedTracks[0].track.album.artists).toEqual([])
  })

  it('populates the shared Liked Songs cache and reuses it on subsequent calls without hitting /me/tracks', async () => {
    let meTracksCalls = 0
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/v1/me')) {
        return jsonResponse({ id: 'shared_user_1', display_name: 'Listener' })
      }
      if (url.includes('/v1/me/tracks')) {
        meTracksCalls += 1
        return jsonResponse({
          items: [
            {
              added_at: '2026-01-02T00:00:00Z',
              track: {
                id: 'trk_1',
                uri: 'spotify:track:trk_1',
                name: 'Shared Song',
                external_ids: { isrc: 'US1234567890' },
                artists: [{ id: 'art1', name: 'Artist 1' }],
                album: {
                  id: 'alb1',
                  name: 'Test Album',
                  album_type: 'album',
                  total_tracks: 1,
                  release_date: '2025-01-01',
                  images: [],
                  artists: [{ id: 'art1', name: 'Artist 1' }],
                },
                duration_ms: 200000,
                track_number: 1,
                disc_number: 1,
                popularity: 75,
              },
            },
          ],
          total: 1,
          limit: 50,
          offset: 0,
          next: null,
        })
      }
      if (url.includes('/v1/me/top/tracks')) {
        return jsonResponse({ items: [], total: 0, limit: 50, offset: 0, next: null })
      }
      if (url.includes('/v1/me/top/artists')) {
        return jsonResponse({ items: [], total: 0, limit: 50, offset: 0, next: null })
      }
      if (url.includes('/v1/albums')) {
        return jsonResponse({ albums: [] })
      }
      if (url.includes('/v1/artists')) {
        return jsonResponse({ artists: [] })
      }
      throw new Error(`Unexpected fetch URL: ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)

    await fetchUserLibraryAndMetadata('test-token', () => {})
    expect(meTracksCalls).toBe(1)

    const cached = await getCachedLikedSongs<{
      id: string
      uri?: string
      external_ids?: { isrc?: string }
    }>('shared_user_1')
    expect(cached).not.toBeNull()
    expect(cached?.items).toHaveLength(1)
    expect(cached?.items[0].track?.external_ids?.isrc).toBe('US1234567890')
    expect(cached?.items[0].track?.uri).toBe('spotify:track:trk_1')

    // Second call for the same user should skip /me/tracks completely
    const dataset2 = await fetchUserLibraryAndMetadata('test-token', () => {})
    expect(meTracksCalls).toBe(1)
    expect(dataset2.savedTracks).toHaveLength(1)
    expect(dataset2.savedTracks[0].track.id).toBe('trk_1')

    // Explicit skipLikedSongsCache: true should re-fetch /me/tracks
    await fetchUserLibraryAndMetadata('test-token', () => {}, {
      skipLikedSongsCache: true,
    })
    expect(meTracksCalls).toBe(2)
  })

  it('does not reuse another user’s shared Liked Songs cache', async () => {
    await setCachedLikedSongs('other_user', [
      {
        added_at: '2026-01-01T00:00:00Z',
        track: {
          id: 'other_trk',
          name: 'Other Track',
          artists: [{ id: 'a1', name: 'Other' }],
          album: {
            id: 'alb_other',
            name: 'Other Album',
            album_type: 'album',
            total_tracks: 1,
            release_date: '2025-01-01',
            images: [],
            artists: [],
          },
          duration_ms: 180000,
          track_number: 1,
          disc_number: 1,
          popularity: 50,
        },
      },
    ])

    let meTracksCalls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/v1/me')) {
          return jsonResponse({ id: 'current_user', display_name: 'Current' })
        }
        if (url.includes('/v1/me/tracks')) {
          meTracksCalls += 1
          return jsonResponse({ items: [], total: 0, limit: 50, offset: 0, next: null })
        }
        if (url.includes('/v1/me/top/')) {
          return jsonResponse({ items: [], total: 0, limit: 50, offset: 0, next: null })
        }
        if (url.includes('/v1/albums') || url.includes('/v1/artists')) {
          return jsonResponse({ albums: [], artists: [] })
        }
        throw new Error(`Unexpected fetch URL: ${url}`)
      }),
    )

    const dataset = await fetchUserLibraryAndMetadata('test-token', () => {})
    expect(meTracksCalls).toBe(1)
    expect(dataset.savedTracks).toHaveLength(0)
  })
})

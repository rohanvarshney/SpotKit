// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchUserLibraryAndMetadata } from './spotifyApi'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('TopAlbums spotifyApi null-safety guards', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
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
})

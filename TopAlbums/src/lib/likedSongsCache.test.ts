// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import { afterEach, describe, expect, it } from 'vitest'
import {
  SHARED_CACHE_DB_NAME,
  SHARED_LIKED_SONGS_CACHE_TTL_MS,
  clearCachedLikedSongs,
  getCachedLikedSongs,
  setCachedLikedSongs,
} from '../../../shared/likedSongsCache'

describe('shared likedSongsCache', () => {
  afterEach(async () => {
    await clearCachedLikedSongs()
  })

  it('uses a 24-hour TTL and shared database name', () => {
    expect(SHARED_LIKED_SONGS_CACHE_TTL_MS).toBe(24 * 60 * 60 * 1000)
    expect(SHARED_CACHE_DB_NAME).toBe('spotkit_shared_db')
  })

  it('stores and restores raw Liked Songs items with fields needed by both TopAlbums and MakeASet', async () => {
    const rawItems = [
      {
        added_at: '2026-10-01T12:00:00Z',
        track: {
          id: 'trk_shared_1',
          uri: 'spotify:track:trk_shared_1',
          name: 'Shared Track',
          duration_ms: 215000,
          track_number: 3,
          disc_number: 1,
          popularity: 82,
          preview_url: 'https://p.scdn.co/mp3-preview/abc',
          external_ids: { isrc: 'USRC17607839' },
          artists: [{ id: 'art1', name: 'Artist One' }],
          album: {
            id: 'alb1',
            name: 'Shared LP',
            album_type: 'album',
            total_tracks: 12,
            release_date: '2025-05-01',
            images: [],
            artists: [{ id: 'art1', name: 'Artist One' }],
          },
        },
      },
    ]

    await setCachedLikedSongs('user_a', rawItems)

    const snapshot = await getCachedLikedSongs<(typeof rawItems)[0]['track']>(
      'user_a',
    )
    expect(snapshot).not.toBeNull()
    expect(snapshot?.userId).toBe('user_a')
    expect(snapshot?.items).toHaveLength(1)
    expect(snapshot?.items[0].track?.external_ids?.isrc).toBe('USRC17607839')
    expect(snapshot?.items[0].track?.album?.album_type).toBe('album')
    expect(snapshot?.items[0].track?.album?.total_tracks).toBe(12)
  })

  it('isolates cached Liked Songs per Spotify user ID and supports selective clearing', async () => {
    await setCachedLikedSongs('user_a', [
      { added_at: '2026-01-01T00:00:00Z', track: { id: 'a1' } },
    ])
    await setCachedLikedSongs('user_b', [
      { added_at: '2026-01-02T00:00:00Z', track: { id: 'b1' } },
    ])

    expect((await getCachedLikedSongs('user_a'))?.items[0].track).toEqual({
      id: 'a1',
    })
    expect((await getCachedLikedSongs('user_b'))?.items[0].track).toEqual({
      id: 'b1',
    })
    expect(await getCachedLikedSongs('user_c')).toBeNull()

    await clearCachedLikedSongs('user_a')
    expect(await getCachedLikedSongs('user_a')).toBeNull()
    expect(await getCachedLikedSongs('user_b')).not.toBeNull()

    await clearCachedLikedSongs()
    expect(await getCachedLikedSongs('user_b')).toBeNull()
  })

  it('ignores expired entries and non-positive TTLs', async () => {
    await setCachedLikedSongs(
      'user_exp',
      [{ added_at: '2026-01-01T00:00:00Z', track: { id: 't1' } }],
      -1000,
    )
    expect(await getCachedLikedSongs('user_exp')).toBeNull()
  })
})
